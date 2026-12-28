import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useActiveProject } from "@/components/providers/project-provider";
import { brainApi, type DraftReceipt, type Drill } from "@/lib/api/brain";
import { ApiClientError } from "@/lib/api/client";
import type { Scope } from "./Task";

type Edits = Pick<Drill, "version" | "answers">;
type Status = "idle" | "saving" | "failed" | "conflict";

export function draftKey(org: string, user: string, id: string) {
  return ["drill-edits", org, user, id];
}

export function useDraft(drill: Drill, { orgId, userId, token, busy }: Scope) {
  const { activeProject } = useActiveProject();
  const cache = useQueryClient();
  const [edits, setEdits] = useState<Edits | null>(() =>
    cache.getQueryData<Edits>(draftKey(orgId, userId, drill.id)) ?? null);
  const latest = useRef(edits);
  const remember = useCallback((value: Edits | null) => {
    latest.current = value;
    setEdits(value);
    cache.setQueryData(draftKey(orgId, userId, drill.id), value);
  }, [cache, orgId, userId, drill.id]);

  // Mantener el foco y la tarea actual mientras se confirma la escritura.
  const [saved, setSaved] = useState<(Edits & DraftReceipt) | null>(null);
  const confirmed = saved && saved.version > drill.version ? saved : drill;
  const answers = edits?.answers ?? drill.tasks.map((_, i) => confirmed.answers[i] ?? null);
  const [status, setStatus] = useState<Status>("idle");
  const [online, setOnline] = useState(() => navigator.onLine);
  const request = useRef<AbortController | null>(null);
  const stale = !!edits && edits.version !== confirmed.version;
  const valid = answers.every(a => !a || (
    Number.isInteger(a.minutes) && a.minutes >= 0 && a.minutes <= 1440 &&
    Number.isInteger(a.interventions) && a.interventions >= 0 && a.interventions <= 100));

  useLayoutEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const resume = () => {
      setOnline(true);
      setStatus(s => s === "failed" ? "idle" : s);
    };
    const pause = () => setOnline(false);
    window.addEventListener("online", resume);
    window.addEventListener("offline", pause);
    return () => {
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", pause);
    };
  }, []);

  const canSave = !!edits && valid && online && !busy && !stale && status !== "conflict" && status !== "saving";
  const save = useCallback(async () => {
    if (!canSave || !edits || latest.current !== edits || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setStatus("saving");
    try {
      const result = await brainApi(token, orgId, activeProject)
        .save(drill.id, edits.version, edits.answers, controller.signal);
      if (controller.signal.aborted) return;
      if (!result?.ok || result.version !== edits.version + 1 || !Number.isFinite(Date.parse(result.draft_saved_at))) {
        throw new Error("Falta la confirmación del servidor");
      }
      setSaved({ ...result, answers: edits.answers });
      // Si se siguió escribiendo, la nueva copia parte de la versión recién confirmada.
      const current = latest.current;
      remember(current && current !== edits ? { ...current, version: result.version } : null);
      setStatus("idle");
    } catch (error) {
      if (!controller.signal.aborted) {
        setStatus(error instanceof ApiClientError && error.status === 409 ? "conflict" : "failed");
      }
    } finally {
      request.current = null;
    }
  }, [canSave, edits, token, orgId, activeProject, drill.id, remember]);

  useEffect(() => {
    if (!canSave || status !== "idle") return;
    const timer = window.setTimeout(save, 1200);
    return () => window.clearTimeout(timer);
  }, [canSave, save, status]);

  function edit(next: Drill["answers"]) {
    remember({ version: confirmed.version, answers: next });
    if (status === "failed") setStatus("idle");
  }
  function loadSaved() {
    remember(null);
    setStatus("idle");
  }
  return { answers, edits, confirmed, stale, valid, online, status, canSave, save, edit, loadSaved };
}
