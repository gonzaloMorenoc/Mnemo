"use client";

import { useLayoutEffect, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { listRuns } from "@/lib/api/endpoints";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";
import { useActiveProject } from "@/components/providers/project-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveOrg } from "@/components/providers/org-provider";
import { RunSelector } from "@/components/autopilot/RunSelector";
import { TriageVerdictList } from "@/components/autopilot/TriageVerdictList";
import { ActionsPanel } from "@/components/autopilot/ActionsPanel";
import { CertificateCard } from "@/components/autopilot/CertificateCard";
import { GateCard } from "@/components/autopilot/GateCard";
import { BriefingCard } from "@/components/autopilot/BriefingCard";
import { RoiPanel } from "@/components/autopilot/RoiPanel";

function updateLocation(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("run", id);
  else url.searchParams.delete("run");
  window.history.replaceState(null, "", url);
}

export default function AutopilotPage() {
  const { activeOrgId: orgId, isLoading } = useActiveOrg();
  const { activeProject, loading } = useActiveProject();
  const { user, accessToken } = useAuth();
  const scope = JSON.stringify([user?.id, orgId, activeProject]);
  const [selection, setSelection] = useState<{ scope: string; id: string | null }>();
  const ready = !!orgId && !!accessToken && !isLoading && !loading;

  useLayoutEffect(() => {
    if (!ready || selection?.scope === scope) return;
    // Un enlace directo solo se aplica al contexto inicial, una vez leído el proyecto guardado.
    const id = selection ? null : new URLSearchParams(window.location.search).get("run");
    if (selection) updateLocation(null);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelection({ scope, id });
  }, [scope, ready, selection]);

  function select(id: string | null) {
    updateLocation(id);
    setSelection({ scope, id });
  }

  return <div className="space-y-7 [overflow-wrap:anywhere]">
    <header>
      <h1 className="text-2xl">Autopilot</h1>
      <p className="text-sm text-slate-600">Revisa los fallos, decide qué corregir y firma el acta de la ejecución.</p>
    </header>
    {!isLoading && !orgId ? <p>Selecciona una organización para ver sus ejecuciones.</p>
      : !ready || selection?.scope !== scope ? <Skeleton className="h-52" />
      : selection.id ? <Analysis key={selection.id} runId={selection.id} orgId={orgId} back={() => select(null)} />
      : <RunSelector key={scope} orgId={orgId} activeProject={activeProject} onRunId={select} />}
  </div>;
}

const phases = ["Triaje", "Acciones", "Acta y publicación"];

function Analysis({ runId, orgId, back }: { runId: string; orgId: string; back: () => void }) {
  const [phase, setPhase] = useState(0);
  const { accessToken, user } = useAuth();
  const valid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(runId);
  // Un enlace puede apuntar a una ejecución antigua o a otra organización del usuario.
  // Consultar por id dentro de la organización antes de mostrar resultados o permitir acciones.
  const lookup = useQuery({
    queryKey: ["runs", orgId, "detail", runId, user?.id],
    queryFn: () => listRuns(accessToken!, orgId, { run_id: runId }),
    enabled: valid,
  });
  const run = lookup.data?.find(r => r.id.toLowerCase() === runId.toLowerCase());
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button onClick={back} className="flex min-h-9 items-center gap-2 text-sm font-semibold text-primary">
        <ArrowLeft size={16} aria-hidden /> Otra ejecución
      </button>
      {run && <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <strong className="text-sm">{run.project}</strong>
        <span className="text-xs text-slate-600">{run.source}
          {run.created_at && " · " + new Date(run.created_at).toLocaleString("es-ES")}
        </span>
        <span className="font-mono text-xs text-slate-600">ID · {run.id}</span>
      </div>}
    </div>
    {!valid ? <p role="alert">El identificador de ejecución debe ser un UUID.</p>
      : lookup.isPending ? <Skeleton className="h-52" />
      : lookup.isError ? <div role="alert" className="space-y-2">
        <p>No se pudo comprobar la ejecución.</p>
        <Button variant="outline" onClick={() => lookup.refetch()}>Reintentar</Button>
      </div> : !run ? <p role="alert">Ejecución no disponible en esta organización. Comprueba el enlace o cambia de organización.</p>
      : <>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
            <BriefingCard runId={runId} />
            <RoiPanel runId={runId} />
          </div>
          <nav aria-label="Revisión de la ejecución" className="flex border-b border-slate-300">
            {phases.map((name, i) => <button key={name} onClick={() => setPhase(i)} aria-pressed={i === phase}
              aria-controls={`phase-${i}`}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 border-b-2 border-transparent px-1 text-[13px] font-semibold text-slate-600 hover:bg-[#edf2ff] aria-pressed:border-primary aria-pressed:text-primary sm:text-base">
              <span aria-hidden className="hidden font-mono text-xs sm:block">0{i + 1}</span>{name}
            </button>)}
          </nav>
          <div id="phase-0" hidden={phase !== 0}><TriageVerdictList runId={runId} /></div>
          <div id="phase-1" hidden={phase !== 1}><ActionsPanel runId={runId} orgId={orgId} /></div>
          <div id="phase-2" hidden={phase !== 2}>
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <CertificateCard runId={runId} />
              <GateCard runId={runId} />
            </div>
          </div>
        </>}
  </div>;
}
