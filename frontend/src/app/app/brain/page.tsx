"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, MessageSquareText, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useActiveProject } from "@/components/providers/project-provider";
import { useActiveOrg } from "@/components/providers/org-provider";
import { useAuth } from "@/components/providers/auth-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { Atlas } from "@/components/brain/Atlas";
import { Portfolio } from "@/components/brain/Portfolio";
import { Drills } from "@/components/brain/Drills";
import { draftKey } from "@/components/brain/useDraft";
import { AnalysisPanel, isSection, type Section } from "@/components/brain/AnalysisPanel";
import { Health } from "@/components/brain/Health";
import { RegressionPanel } from "../test-plan/RegressionPanel";
import { Overview } from "@/components/brain/Overview";
import { brainApi } from "@/lib/api/brain";
import { ApiClientError } from "@/lib/api/client";
import styles from "@/components/brain/brain.module.css";

const subscribe = (fn: () => void) => {
  window.addEventListener("hashchange", fn);
  window.addEventListener("popstate", fn);
  return () => {
    window.removeEventListener("hashchange", fn);
    window.removeEventListener("popstate", fn);
  };
};

function Board({ orgId, project, token, userId }: { orgId: string; project: string; token: string; userId: string }) {
  const cache = useQueryClient();
  const { orgs } = useActiveOrg();
  const role = orgs?.find(item => item.id === orgId)?.role;
  const api = brainApi(token, orgId, project);
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => "");
  const section = isSection(hash) ? hash : null;
  const impact = hash === "#impacto";
  const drills = hash === "#relevo";
  const query = useQuery({
    queryKey: ["brain", orgId, project, userId, role], gcTime: 0,
    queryFn: api.load, refetchOnWindowFocus: false, refetchOnMount: "always", retry: false,
  });
  const mutation = useMutation({
    mutationFn: api.change,
    onSuccess: async (_, cmd) => {
      toast.success(({ start: "Ensayo iniciado", practice: "Práctica iniciada", submit: "Enviado a revisión",
        discard: "Borrador descartado", withdraw: "Ensayo retirado", validate: "Ensayo validado", return: "Cambios solicitados",
        resolve: "Solución vinculada", repeat: "Repetición iniciada" })[cmd.action]);
      if (cmd.action === "discard" || cmd.action === "submit") {
        cache.removeQueries({ queryKey: draftKey(orgId, userId, cmd.drill_id), exact: true });
      }
      await query.refetch();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const data = query.data;
  const busy = mutation.isPending || query.isFetching;
  const noAccess = query.error instanceof ApiClientError && [401, 403, 404].includes(query.error.status);
  const failure = <div role="alert" className={styles.notice}>
    {noAccess ? "Este proyecto ya no está disponible para tu cuenta." : "No se pudo actualizar el panel."}
    {" "}<button className={styles.link} onClick={() => query.refetch()}>Reintentar</button>
  </div>;
  if (query.isError && (!data || noAccess)) return failure;
  if (!data) return <Skeleton className="mt-5 h-56 w-full rounded-xl" />;
  const pending = data.pending_count ?? 0;
  const notice = pending ? `${pending} por revisar` : data.blocker_count ?
    `${data.blocker_count} ${data.blocker_count === 1 ? "bloqueo" : "bloqueos"}` :
    data.drills.some(d => d.mine && d.state === "draft") ? "Borrador" : "";
  const health = hash === "#salud" && !!data.health;
  function switchView(fragment: "" | "#relevo" | "#salud" | "#impacto" | Section) {
    history.replaceState(null, "", location.pathname + location.search + fragment);
    window.dispatchEvent(new Event("hashchange"));
  }
  return (
    <>
      <div className={styles.toolbar}>
        <button aria-pressed={!drills && !health && !impact && !section} onClick={() => switchView("")}>Resumen</button>
        {data.health && <button aria-pressed={health} onClick={() => switchView("#salud")}>
          Salud <span className={styles.count}>{data.health.total}</span>
        </button>}
        <button aria-pressed={impact} onClick={() => switchView("#impacto")}>Impacto</button>
        <button aria-pressed={!!section} onClick={() => switchView("#entrega")}>Análisis</button>
        <button aria-pressed={drills} onClick={() => switchView("#relevo")}>
          Relevo {notice && <span className={styles.count}>{notice}</span>}
        </button>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-xs text-slate-600 sm:inline">
            {data.active} {data.active === 1 ? "ficha activa" : "fichas activas"} · {new Date(query.dataUpdatedAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
          </span>
          <button title="Actualizar panel" aria-label="Actualizar" className={styles.reload} disabled={busy}
            onClick={() => { mutation.reset(); void cache.invalidateQueries({ queryKey: ["brain", orgId, project, userId] }); }}>
            <RefreshCw className={query.isFetching ? "motion-safe:animate-spin" : ""} size={16} />
          </button>
        </div>
      </div>
      {query.isError && failure}
      {data.partial && <p role="status" className={styles.notice}>Análisis parcial. Se alcanzó el límite de fichas, ejecuciones, resultados o hallazgos. Puede faltar evidencia.</p>}
      {mutation.error && <p role="alert" className={styles.notice}>{mutation.error.message}</p>}
      {health && data.health && <Health report={data.health} active={data.active} orgId={orgId} token={token}
        readOnly={data.role === "viewer"} onDrill={() => switchView("#relevo")} />}
      <div hidden={!impact}>
        <RegressionPanel orgId={orgId} project={project} token={token} initialStory="" />
      </div>
      {section && <AnalysisPanel key={data.role} section={section} navigate={switchView} orgId={orgId}
        project={project} userId={userId} token={token} readOnly={data.role === "viewer"} />}
      <div hidden={drills || health || impact || !!section}>
        <Overview data={data} token={token} orgId={orgId} onDrill={() => {
          switchView("#relevo");
          window.scrollTo({ top: 0 });
        }} />
      </div>
      <div hidden={!drills}>
        <Drills userId={userId} data={data} orgId={orgId} token={token} busy={busy || query.isError} send={mutation.mutate} />
      </div>
    </>
  );
}

function ProjectPicker() {
  const { projects, setActiveProject, loading, failed, retry } = useActiveProject();
  const [filter, setFilter] = useState("");
  if (loading) return <Skeleton className="mt-6 h-56" />;
  if (failed) return <div role="alert" className={styles.notice}>No se pudieron cargar los proyectos.
    {" "}<button className={styles.link} onClick={retry}>Reintentar</button></div>;
  const matches = projects.filter(p => p.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  return <section className={styles.picker}>
    <div>
      <h2 className={styles.heading}>{projects.length ? "Elige un proyecto" : "Todavía no hay proyectos activos"}</h2>
      <p className="mt-2 text-sm text-slate-600">{projects.length ?
        "Consulta su memoria, revisa las pruebas y ensaya el relevo." : "Crea un proyecto o importa una ejecución para empezar."}</p>
      {projects.length > 6 && <input className={styles.input} type="search" aria-label="Buscar proyecto"
        placeholder="Buscar por nombre" value={filter} onChange={e => setFilter(e.target.value)} />}
      {projects.length === 0 && <Link className={styles.link + " mt-5"} href="/app/integrations">Abrir integraciones <ArrowUpRight size={15} /></Link>}
      <ul className="mt-5">
        {matches.map(p => <li key={p.id}><button onClick={() => setActiveProject(p.key)}>
          <span>{p.name}</span><ArrowRight size={16} />
        </button></li>)}
      </ul>
      {!matches.length && filter && <p>Sin coincidencias.</p>}
    </div>
    <div className={styles.illustration}><Atlas /></div>
  </section>;
}

export default function BrainPage() {
  const { activeOrgId } = useActiveOrg();
  const { user } = useAuth();
  const { activeProject } = useActiveProject();
  return <Workspace key={JSON.stringify([activeOrgId, user?.id, activeProject])} />;
}

function Workspace() {
  const { activeOrgId, orgs } = useActiveOrg();
  const [portfolio, setPortfolio] = useState(false);
  const org = orgs?.find(item => item.id === activeOrgId);
  const canCompare = org?.role === "admin" || org?.role === "owner";
  const { accessToken, user } = useAuth();
  const { activeProject, projects, setActiveProject, loading } = useActiveProject();
  const reportId = useSyncExternalStore(subscribe,
    () => new URLSearchParams(location.search).get("informe"), () => null);
  const target = projects.find(p => p.id === reportId);
  if (reportId && (!target || target.key !== activeProject)) {
    if (loading) return <Skeleton className="mt-5 h-56 w-full rounded-xl" />;
    return <section className={styles.workspace}>
      <h1 className={styles.heading}>Informe de relevo</h1>
      {target ? <button className={styles.primary} onClick={() => setActiveProject(target.key)}>
        Abrir relevo de {target.name}
      </button> : <p>El proyecto no está disponible en la organización activa. Comprueba tu organización y tus permisos.</p>}
      <Link href="/app/brain" className={styles.link}>Volver a Project Brain</Link>
    </section>;
  }
  if (portfolio && canCompare && user && accessToken) {
    return <div className={`brain-workspace ${styles.workspace}`}>
      <header className={styles.masthead}>
        <div><p className={styles.caption}>{org.name} · Project Brain</p>
          <h1 className={styles.title}>Cartera de proyectos</h1></div>
        <button className={styles.secondary} onClick={() => setPortfolio(false)}>Volver al proyecto</button>
      </header>
      <Portfolio orgId={activeOrgId} userId={user.id} token={accessToken} open={row => {
        if (!projects.some(p => p.id === row.id && p.key === row.key)) {
          toast.error("Actualiza la lista de proyectos antes de abrir el relevo.");
          return;
        }
        history.replaceState(null, "", location.pathname + "#relevo");
        window.dispatchEvent(new Event("hashchange"));
        setActiveProject(row.key);
        setPortfolio(false);
        window.scrollTo(0, 0);
      }} />
    </div>;
  }
  const name = projects.find(p => p.key === activeProject)?.name || activeProject;
  return (
    <div className={`brain-workspace ${styles.workspace}`}>
      <header className={styles.masthead}>
        <div className="min-w-0">
          {name && <p className={styles.caption}>Project Brain</p>}
          <h1 className={styles.title} data-long={name.length > 32}>{name || "Project Brain"}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCompare && <button className={styles.secondary} onClick={() => setPortfolio(true)}>Ver cartera</button>}
          {name && <Link className={styles.primary} href="/app/knowledge?tab=preguntar" aria-label="Preguntar a Mnemo" title="Preguntar a Mnemo">
            <MessageSquareText size={17} aria-hidden /><span>Preguntar<span className="hidden sm:inline"> a Mnemo</span></span>
          </Link>}
        </div>
      </header>
      {activeProject && activeOrgId && accessToken && user ?
        <Board key={JSON.stringify([activeOrgId, activeProject, user.id])} orgId={activeOrgId} project={activeProject} token={accessToken} userId={user.id} /> :
        <ProjectPicker key={activeOrgId} />}
    </div>
  );
}
