"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/components/providers/auth-provider";
import { projectParam } from "@/components/providers/project-provider";
import { ingestReport, listRuns } from "@/lib/api/endpoints";
import { VerdictBadge } from "@/components/ui/verdict-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FileDropzone } from "@/components/ui/file-dropzone";

const heading = "font-display text-[27px] font-semibold leading-tight tracking-tight";
const caption = "font-mono text-[11px] font-semibold uppercase tracking-[.13em] text-primary";

export function RunSelector({ orgId, activeProject = "", onRunId }: {
  orgId: string; activeProject?: string; onRunId: (id: string) => void;
}) {
  const { accessToken, user } = useAuth();
  const qc = useQueryClient();
  const [project, setProject] = useState(activeProject);
  const [file, setFile] = useState<File | null>(null);
  const [manualId, setManualId] = useState("");
  const recent = useQuery({
    queryKey: ["runs", orgId, "selector", activeProject, user?.id],
    queryFn: () => listRuns(accessToken!, orgId, { limit: 8, ...projectParam(activeProject) }),
    enabled: Boolean(accessToken && orgId),
  });

  const upload = useMutation({
    mutationFn: (form: FormData) => ingestReport(accessToken!, form),
    onSuccess: () => {
      for (const key of ["runs", "defects", "brain", "continuity", "projects"]) {
        void qc.invalidateQueries({ queryKey: [key, orgId] });
      }
    },
  });
  const busy = upload.isPending;
  function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !orgId || !accessToken || busy) return;
    const form = new FormData();
    form.append("file", file);
    form.append("project", project.trim() || "default");
    form.append("source", "auto");
    form.append("org_id", orgId);
    // El callback de la suscripción deja de ejecutarse si se cambia de organización durante la subida.
    upload.mutate(form, { onSuccess: result => onRunId(result.run_id) });
  }

  return <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] xl:gap-12">
    <section className="min-w-0 space-y-5">
      <form onSubmit={handleUpload} className="rounded-xl border border-[#d1dfff] bg-[#e9efff] p-5 sm:p-7">
        <fieldset disabled={busy} className="min-w-0 space-y-5" aria-busy={busy}>
          <div>
            <p className={caption}>Nueva ejecución</p>
            <h2 className={heading + " mt-2"}>Analizar un informe</h2>
          </div>
          <div className="space-y-2">
            <Label htmlFor="project">Proyecto</Label>
            <Input id="project" className="h-11 rounded-lg border-blue-200" value={project}
              onChange={e => setProject(e.target.value)} placeholder="default" />
            {!project.trim() && <p className="text-xs text-slate-600">Si lo dejas vacío, se guardará en «default».</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="file">Informe de pruebas</Label>
            <FileDropzone id="file" file={file} onFile={f => { upload.reset(); setFile(f); }}
              hint="JUnit, TestNG, Robot, Allure, Playwright, Cypress o Cucumber. Detectamos el formato al subirlo." />
          </div>
          {upload.error && <p role="alert" className="text-sm text-red-700">{upload.error.message}</p>}
          <Button type="submit" className="h-11 w-full rounded-lg" disabled={!file || busy || !accessToken || !orgId}>
            {busy ? "Analizando…" : "Analizar informe"}
          </Button>
        </fieldset>
      </form>
      <details className="px-1 text-sm">
        <summary className="cursor-pointer font-semibold text-primary">Abrir por identificador</summary>
        <form className="mt-3 flex items-end gap-2"
          onSubmit={e => { e.preventDefault(); if (!busy && manualId.trim()) onRunId(manualId.trim()); }}>
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor="manual">Identificador de ejecución</Label>
            <Input id="manual" value={manualId} onChange={e => setManualId(e.target.value)} placeholder="UUID" />
          </div>
          <Button variant="outline" type="submit" disabled={!manualId.trim() || busy}>Abrir</Button>
        </form>
      </details>
    </section>
    <section className="min-w-0 space-y-3">
      <h2 className={heading}>Ejecuciones recientes</h2>
      {recent.isPending ? <p role="status">Cargando…</p>
        : recent.isError ? <div role="alert" className="space-y-3 text-sm">
          <p>No se pudo cargar el historial.</p>
          <Button variant="outline" onClick={() => recent.refetch()}>Reintentar</Button>
        </div> : !recent.data.length ? <p className="text-sm text-slate-600">Aún no hay runs. Sube el primer informe para ver aquí el resultado.</p>
        : <ul className="divide-y border-y">
          {recent.data.map(r => <li key={r.id}>
            <button type="button" disabled={busy} onClick={() => onRunId(r.id)}
              className="group flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left text-sm hover:bg-[#edf2ff] sm:px-2">
              <span className="min-w-0 flex-1 basis-32">
                <span className="block font-semibold group-hover:text-primary">{r.project}</span>
                <span className="text-xs text-slate-600">
                  {r.created_at && <time dateTime={r.created_at}>{new Date(r.created_at).toLocaleString("es-ES",
                    { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · </time>}
                  {r.source}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs">
                <span>{r.failures} {r.failures === 1 ? "fallo" : "fallos"}</span>
                <VerdictBadge verdict={r.verdict} />
                <ChevronRight className="text-primary" size={16} aria-hidden />
              </span>
            </button>
          </li>)}
        </ul>}
    </section>
  </div>;
}
