"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CircleAlert, ClipboardCheck, Orbit, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useActiveProject } from "@/components/providers/project-provider";
import { useActiveOrg } from "@/components/providers/org-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ReviewSource } from "@/components/knowledge/KnowledgeInsights";
import { Drills } from "@/components/brain/Drills";
import { brainApi, type Brain } from "@/lib/api/brain";

const link = "text-sm font-semibold text-blue-700 underline-offset-2 hover:underline";
const labels = { pass: "Superadas", fail: "Fallidas", flaky: "Intermitentes", skipped: "Omitidas" };
const colors = { pass: "bg-teal-500", fail: "bg-rose-500", flaky: "bg-amber-400", skipped: "bg-slate-300" };

function Signals({ data }: { data: Brain }) {
  const count = Object.values(data.tests).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-5">
      <Card className="space-y-4">
        <h2 className="font-semibold">Último resultado por prueba</h2>
        {count > 0 ? <>
          <div className="flex h-2 overflow-hidden rounded-full" aria-hidden>
            {(Object.keys(labels) as (keyof typeof labels)[]).map(key =>
              <div key={key} className={colors[key]} style={{ width: ((data.tests[key] ?? 0) * 100 / count) + "%" }} />)}
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            {(Object.keys(labels) as (keyof typeof labels)[]).map(key =>
              <div key={key} className="flex items-center gap-1.5">
                <span className={`size-2 rounded-full ${colors[key]}`} />
                {labels[key]} <strong className="ml-auto">{data.tests[key] ?? 0}</strong>
              </div>)}
          </div>
          <p className="text-xs text-zinc-600">Una observación por nombre entre las últimas 100 ejecuciones, aunque procedan de versiones distintas.</p>
          {data.recent.map(r => <Link key={r.name} href={`/app/autopilot?run=${encodeURIComponent(r.run_id)}`}
            className="block border-t pt-3 text-sm hover:underline">
            <span className={r.status === "fail" ? "text-rose-700" : "text-amber-800"}>
              {r.status === "fail" ? "Fallo" : "Intermitente"} · {new Date(r.ran_at).toLocaleDateString("es-ES")}
            </span>
            <span className="block font-medium">{r.name} <ArrowUpRight size={14} className="inline" /></span>
          </Link>)}
        </> : <p className="text-sm text-zinc-600">Aún no hay resultados para este proyecto.</p>}
      </Card>
      <Card className="space-y-4">
        <h2 className="font-semibold">Continuidad del proyecto</h2>
        {data.continuity.dimensions.map(d => <div key={d.key} className="space-y-1">
          <div className="flex justify-between gap-2 text-sm"><span>{d.label}</span>
            <strong>{d.den ? `${d.num}/${d.den}` : "Sin datos"}</strong>
          </div>
          {d.den > 0 && <div className="h-1.5 overflow-hidden rounded bg-slate-100">
            <div className="h-full bg-indigo-500" style={{ width: (100 * d.num / d.den) + "%" }} />
          </div>}
        </div>)}
        <Link className={link} href="/app/continuity">Ver índice y acta de traspaso →</Link>
      </Card>
    </div>
  );
}

function Gaps({ data, orgId, token }: { data: Brain; orgId: string; token: string }) {
  const [limit, setLimit] = useState(5);
  return (
    <Card>
      <h2 className="text-lg font-semibold">Lagunas de conocimiento</h2>
      <p className="mb-3 text-sm text-zinc-600">Señales para revisar por orden de prioridad. Los vínculos con pruebas proceden de etiquetas y familias de defectos.</p>
      {!data.gaps.length && <p className="py-4 text-sm">Sin alertas en la evidencia analizada.</p>}
      {data.gaps.slice(0, limit).map((gap, i) => <article key={gap.kind + i + gap.refs.map(s => s.id).join()} className="space-y-2 border-t py-4">
        <h3 className="flex items-start gap-2 font-semibold">
          <CircleAlert size={18} className={`mt-0.5 shrink-0 ${gap.kind === "failure" ? "text-rose-600" : "text-amber-600"}`} />
          {gap.title}
        </h3>
        <div className="space-y-2 pl-6">
          {gap.refs.map(ref => <ReviewSource key={ref.id} source={ref} orgId={orgId} token={token} />)}
          <p className="text-sm text-zinc-600">{gap.action}</p>
          {gap.run_id ? <Link className={link} href={`/app/autopilot?run=${encodeURIComponent(gap.run_id)}`}>Ver ejecución →</Link> :
            gap.kind === "ci" ? <Link className={link} href="/app/integrations">Conectar CI →</Link> :
            gap.kind === "guide" || gap.kind === "support" ? <Link className={link} href="/app/knowledge?tab=capturar">Documentar →</Link> : null}
        </div>
      </article>)}
      {data.gaps.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 5)}>Mostrar más</Button>}
      {data.gap_count > data.gaps.length && <p className="mt-2 text-xs">Se muestran las primeras {data.gaps.length} señales de {data.gap_count}.</p>}
    </Card>
  );
}

function Board({ orgId, project, token, userId }: { orgId: string; project: string; token: string; userId: string }) {
  const api = brainApi(token, orgId, project);
  const [drills, setDrills] = useState(false);
  const query = useQuery({
    queryKey: ["brain", orgId, project, userId],
    queryFn: api.load, refetchOnWindowFocus: false, refetchOnMount: "always", retry: false,
  });
  const mutation = useMutation({
    mutationFn: api.change,
    onSuccess: async (_, cmd) => {
      toast.success(({ start: "Ensayo iniciado", save: "Borrador guardado", submit: "Enviado a revisión",
        discard: "Borrador descartado", withdraw: "Ensayo retirado", validate: "Ensayo validado", return: "Cambios solicitados",
        resolve: "Bloqueo cerrado" })[cmd.action]);
      await query.refetch();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const data = query.data;
  if (query.isError) return <Card role="alert">No se pudo actualizar el panel.{" "}
    <Button variant="outline" onClick={() => query.refetch()}>Reintentar</Button></Card>;
  if (!data) return <Skeleton className="h-56 w-full rounded-xl" />;
  const last = data.drills.find(d => d.metrics);
  const pending = data.drills.filter(d => !d.mine && d.state === "submitted").length;
  const busy = mutation.isPending || query.isFetching;
  return (
    <div className="space-y-5 [overflow-wrap:anywhere]">
      <section className="grid grid-cols-2 gap-4 rounded-2xl bg-primary p-4 text-white sm:grid-cols-3 sm:p-6">
        <div>
          <p className="text-sm text-blue-100">Índice de continuidad</p>
          <p className="my-1 text-xl font-semibold sm:text-3xl">{data.continuity.score === null ? "Sin datos" : `${data.continuity.score}/100`}</p>
          <p className="text-xs text-blue-100">{data.continuity.score === null ? "Faltan dimensiones medibles" : "Documentación del proyecto"}</p>
        </div>
        <div>
          <p className="text-sm text-blue-100">Lagunas detectadas</p>
          <p className="my-1 text-xl font-semibold sm:text-3xl">{data.gap_count}</p>
          <p className="text-xs text-blue-100">{data.active} fichas activas analizadas</p>
        </div>
        <div className="col-span-2 border-t border-white/20 pt-3 sm:col-span-1 sm:border-0 sm:pt-0">
          <p className="text-sm text-blue-100">Último relevo validado</p>
          <p className="my-1 text-xl font-semibold sm:text-3xl">{last?.metrics ? last.metrics.autonomy + "%" : "Sin evaluar"}</p>
          <p className="text-xs text-blue-100">{last?.metrics ? `${last.metrics.independent} de ${last.metrics.total} tareas sin ayuda · ${last.participant}` : "Autonomía del participante"}</p>
        </div>
      </section>
      {data.partial && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Análisis parcial. Se alcanzó un límite de fichas, ejecuciones, resultados o hallazgos. Puede faltar evidencia.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={!drills ? "default" : "outline"} aria-pressed={!drills} onClick={() => setDrills(false)}>Resumen</Button>
        <Button size="sm" className="h-auto min-h-8 whitespace-normal" variant={drills ? "default" : "outline"} aria-pressed={drills} onClick={() => setDrills(true)}>
          <ClipboardCheck size={16} />Relevo {pending > 0 && `· ${pending} por revisar`} {data.blocker_count > 0 && `· ${data.blocker_count} bloqueos`}
        </Button>
        <Button size="sm" variant="ghost" className="ml-auto" disabled={busy} onClick={() => { mutation.reset(); void query.refetch(); }}>
          <RefreshCw size={14} />Actualizar
        </Button>
      </div>
      {mutation.error && <p role="alert" className="text-sm text-rose-700">{mutation.error.message}</p>}
      <div hidden={drills}>
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          <Gaps data={data} token={token} orgId={orgId} />
          <Signals data={data} />
        </div>
      </div>
      <div hidden={!drills}>
        <Drills data={data} orgId={orgId} token={token} busy={busy} send={mutation.mutate} />
      </div>
    </div>
  );
}

export default function BrainPage() {
  const { activeOrgId } = useActiveOrg();
  const { accessToken, user } = useAuth();
  const { activeProject, projects, setActiveProject } = useActiveProject();
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><Orbit size={25} />Project Brain</h1>
          <p className="text-sm text-zinc-600">Qué revisar y qué puede resolver el equipo sin ayuda.</p>
        </div>
        {activeProject ? <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild><Link href="/app/knowledge?tab=preguntar">Preguntar a Mnemo</Link></Button>
          <Button size="sm" variant="outline" asChild><Link href="/app/test-plan">Plan de pruebas</Link></Button>
        </div> : <select aria-label="Proyecto del panel" className="max-w-full rounded-xl border bg-white p-2 text-sm"
          value={activeProject} onChange={e => setActiveProject(e.target.value)}>
          <option value="">Selecciona un proyecto</option>
          {projects.map(p => <option key={p.id} value={p.key}>{p.name}</option>)}
        </select>}
      </header>
      {activeProject && activeOrgId && accessToken && user ?
        <Board key={JSON.stringify([activeOrgId, activeProject, user.id])} orgId={activeOrgId} project={activeProject} token={accessToken} userId={user.id} /> :
        <Card>Elige un proyecto para consultar su memoria y ensayar el relevo. Solo se analizan fichas propias del proyecto.</Card>}
    </div>
  );
}
