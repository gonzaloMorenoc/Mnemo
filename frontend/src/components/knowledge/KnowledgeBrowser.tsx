"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useAuth } from "@/components/providers/auth-provider";
import { deleteKnowledge, listKnowledge, listKnowledgeRevisions, updateKnowledge } from "@/lib/api/endpoints";
import type { KnowledgeItem } from "@/lib/api/types";
import { Badge } from "@/components/ui/badge";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { KIND_OPTIONS, kindLabel } from "@/lib/kinds";

export function KnowledgeBrowser({ orgId, activeProject = "" }: { orgId: string; activeProject?: string }) {
  const { accessToken } = useAuth();
  const qc = useQueryClient();
  const [kind, setKind] = useState("todos");
  const [status, setStatus] = useState("todos");
  const [project, setProject] = useState(activeProject);

  const query = useQuery({
    queryKey: ["knowledge-browse", orgId, kind, status, project],
    queryFn: () =>
      listKnowledge(accessToken!, orgId, {
        ...(project ? { project } : {}),
        ...(kind !== "todos" ? { kind } : {}),
        ...(status !== "todos" ? { status } : {}),
      }),
    enabled: Boolean(accessToken && orgId),
  });
  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ["knowledge-browse", orgId] });

  const items = query.data ?? [];
  // Proyectos presentes en los datos cargados → opciones del filtro (client-side)
  const projects = Array.from(
    new Set([project, ...items.map((i) => i.project)].filter((p): p is string => Boolean(p))),
  ).sort();
  const visible = !project ? items : items.filter((i) => i.project === project);

  return (
    <Card className="max-w-2xl">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          Explorar la memoria
          {visible.length > 0 && <Badge>{visible.length}</Badge>}
        </CardTitle>
        <div className="flex flex-wrap justify-end gap-2">
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger className="w-[160px]" aria-label="Filtrar por tipo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos los tipos</SelectItem>
              {KIND_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-[130px]" aria-label="Filtrar por estado">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todo estado</SelectItem>
              <SelectItem value="activo">Activo</SelectItem>
              <SelectItem value="obsoleto">Obsoleto</SelectItem>
            </SelectContent>
          </Select>
          {!activeProject && projects.length > 0 && (
            <Select value={project ? `p:${project}` : "todos"} onValueChange={(v) => setProject(v.slice(0, 2) === "p:" ? v.slice(2) : "")}>
              <SelectTrigger className="w-[170px]" aria-label="Filtrar por proyecto">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los proyectos</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p} value={`p:${p}`}>{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {query.isError ? (
          <p role="alert" className="text-sm text-red-700">No se pudieron cargar las fichas.{" "}
            <button type="button" className="font-semibold underline" onClick={() => query.refetch()}>Reintentar</button>
          </p>
        ) : query.isLoading ? (
          <p className="text-sm text-zinc-500">Cargando…</p>
        ) : visible.length === 0 ? (
          kind === "todos" && status === "todos" && !project ? (
            <p className="text-sm text-zinc-500">
              La memoria está vacía. Captura tu primer conocimiento en la pestaña
              «Capturar» o aprueba las propuestas de la IA.
            </p>
          ) : (
            <p className="text-sm text-zinc-500">Sin resultados con estos filtros.</p>
          )
        ) : (
          visible.map((it) => (
            <ItemCard key={it.id} item={it} orgId={orgId} token={accessToken!} onDone={invalidate} />
          ))
        )}
      </CardContent>
    </Card>
  );
}

export function KnowledgeBody({ item }: { item: KnowledgeItem }) {
  const fields = [["Reto", item.challenge], ["Enfoque", item.approach], ["Resultado", item.outcome],
    ["Etiquetas", item.tags?.join(" · ")]].filter(([, value]) => value?.trim());
  if (!fields.length) return <p className="text-sm text-slate-600">Esta ficha solo contiene el título.</p>;
  return <dl className="space-y-2 border-l-2 border-blue-200 pl-3 text-sm text-slate-700 [overflow-wrap:anywhere]">
    {fields.map(([name, value]) => <div key={name}>
      <dt className="text-xs font-bold text-slate-600">{name}</dt>
      <dd className="whitespace-pre-wrap">{value}</dd>
    </div>)}
  </dl>;
}

export function ItemCard({
  item,
  orgId,
  token,
  onDone,
  showDetails = false,
}: {
  item: KnowledgeItem;
  showDetails?: boolean;
  orgId: string;
  token: string;
  onDone: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editRevision, setEditRevision] = useState(item.revision);
  const [expanded, setExpanded] = useState(false);
  const history = useQuery({
    queryKey: ["knowledge-revisions", orgId, item.id, item.revision],
    queryFn: () => listKnowledgeRevisions(token, item.id, orgId),
    enabled: expanded,
  });
  const draft = () => ({
    title: item.title ?? "",
    challenge: item.challenge ?? "",
    approach: item.approach ?? "",
    outcome: item.outcome ?? "",
    domain: item.domain ?? "",
    tags: (item.tags ?? []).join(", "),
  });
  const [form, setForm] = useState(draft);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      updateKnowledge(token, item.id, { org_id: orgId, expected_revision: editing ? editRevision : item.revision, ...body }),
    onSuccess: () => {
      toast.success("Guardado.");
      setEditing(false);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: () => deleteKnowledge(token, item.id, orgId),
    onSuccess: () => {
      toast.success("Borrado.");
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const obsoleto = item.status === "obsoleto";
  const busy = update.isPending || del.isPending;

  return (
    <div className={`space-y-2 rounded-xl border border-zinc-200 p-3 [overflow-wrap:anywhere] ${obsoleto ? "bg-zinc-50 opacity-70" : "bg-white"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{kindLabel(item.kind)}</Badge>
        {item.project && (
          <Badge className="border-blue-200 bg-blue-50 text-blue-700">Proyecto: {item.project}</Badge>
        )}
        {item.domain && <Badge variant="user">Dominio: {item.domain}</Badge>}
        {obsoleto && <Badge className="bg-amber-100 text-amber-800">Obsoleto</Badge>}
        {item.source === "auto_triage" && (
          <span className="flex items-center gap-1 text-xs text-zinc-500">
            inferida del triaje
            <InfoTooltip term="triaje" />
          </span>
        )}
        {item.source_url && (
          <a
            href={item.source_url}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-zinc-500 underline underline-offset-2 hover:text-zinc-900"
          >
            Ver original ↗
          </a>
        )}
      </div>
      {!showDetails && <p className="text-sm font-medium text-zinc-900">{item.title}</p>}
      {!editing && (showDetails ? <KnowledgeBody item={item} /> : <>
        {item.challenge && <p className="line-clamp-2 text-sm text-zinc-600">{item.challenge}</p>}
        {(item.challenge || item.approach || item.outcome || item.tags?.length > 0) && (
          <details>
            <summary className="mb-2 text-sm font-semibold text-primary">Ver ficha completa</summary>
            <KnowledgeBody item={item} />
          </details>
        )}
      </>)}

      {item.revision && (
        <button type="button" className="text-xs font-medium text-blue-700 underline"
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          Historial · v{item.revision}
        </button>
      )}
      {expanded && (
        <div className="max-h-80 space-y-2 overflow-auto rounded-lg bg-zinc-50 p-3 text-sm">
          {history.isLoading && <p>Cargando historial…</p>}
          {history.isError && <p role="alert">No se pudo consultar el historial.</p>}
          {history.data?.map(({ revision, recorded_at, actor_id, content }) => (
            <details key={revision}>
              <summary className="cursor-pointer">v{revision} · {content.title} · {content.status}</summary>
              <p className="break-all text-xs text-zinc-500">
                {new Date(recorded_at).toLocaleString("es")} · {actor_id ?? "Autor desconocido"}
              </p>
              <p>{[content.project, content.domain, kindLabel(content.kind), ...(content.tags ?? [])].filter(Boolean).join(" · ")}</p>
              {content.challenge && <p className="whitespace-pre-wrap">Reto · {content.challenge}</p>}
              {content.approach && <p className="whitespace-pre-wrap">Enfoque · {content.approach}</p>}
              {content.outcome && <p className="whitespace-pre-wrap">Resultado · {content.outcome}</p>}
            </details>
          ))}
        </div>
      )}
      {editing && (
        <div className="space-y-2">
          <div className="space-y-1.5">
            <Label htmlFor={`bt-${item.id}`}>Título</Label>
            <Input id={`bt-${item.id}`} maxLength={300} value={form.title} onChange={(e) => set("title", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`bc-${item.id}`}>Reto / problema</Label>
            <Textarea id={`bc-${item.id}`} rows={3} maxLength={4000} value={form.challenge} onChange={(e) => set("challenge", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`ba-${item.id}`}>Enfoque / solución</Label>
            <Textarea id={`ba-${item.id}`} rows={3} maxLength={4000} value={form.approach} onChange={(e) => set("approach", e.target.value)} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`bd-${item.id}`}>Dominio</Label>
              <Input id={`bd-${item.id}`} maxLength={300} value={form.domain} onChange={(e) => set("domain", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`bg-${item.id}`}>Etiquetas (coma)</Label>
              <Input id={`bg-${item.id}`} value={form.tags} onChange={(e) => set("tags", e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`bo-${item.id}`}>Resultado</Label>
            <Textarea id={`bo-${item.id}`} rows={2} maxLength={4000} value={form.outcome} onChange={(e) => set("outcome", e.target.value)} />
          </div>
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {editing ? (
          <>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={busy || !form.title.trim()}
              onClick={() =>
                update.mutate({
                  title: form.title,
                  challenge: form.challenge || null,
                  approach: form.approach || null,
                  outcome: form.outcome || null,
                  domain: form.domain || null,
                  tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
                })
              }
            >
              {update.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setForm(draft()); setEditRevision(item.revision); setEditing(true); }}>
              Editar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => update.mutate({ status: obsoleto ? "activo" : "obsoleto" })}
            >
              {obsoleto ? "Reactivar" : "Marcar obsoleto"}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="ghost" disabled={busy}>Borrar</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogTitle>¿Borrar este conocimiento?</AlertDialogTitle>
                <AlertDialogDescription>
                  También se borrará todo el historial. Si el conocimiento quedó desfasado,
                  usa &quot;Marcar obsoleto&quot; — se conserva pero deja de usarse en las respuestas.
                </AlertDialogDescription>
                <div className="mt-4 flex justify-end gap-3">
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction onClick={() => del.mutate()}>Borrar</AlertDialogAction>
                </div>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </div>
    </div>
  );
}
