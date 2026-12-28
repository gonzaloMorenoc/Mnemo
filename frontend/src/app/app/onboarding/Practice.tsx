"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, RefreshCw } from "lucide-react";
import { ReviewSource } from "@/components/knowledge/KnowledgeInsights";
import { Button } from "@/components/ui/button";
import { brainApi, type Track } from "@/lib/api/brain";
import s from "./practice.module.css";

type Props = { org: string; token: string; project: string; userId: string };
const kinds: Record<string, string> = {
  regla_negocio: "Regla de negocio", flujo: "Flujo", riesgo: "Riesgo", runbook: "Procedimiento",
  leccion: "Lección", decision: "Decisión", patron: "Patrón", incident: "Incidencia histórica",
};
const guidance: Record<string, string> = {
  flujo: "Identifica la precondición, los pasos y el estado final. Anota en qué punto comprobarías cada cambio.",
  regla_negocio: "Compara un dato dentro del límite, otro justo en el límite y uno fuera de él.",
  riesgo: "Relaciona el fallo con su impacto en el usuario y define una condición concreta para frenar la entrega.",
  runbook: "Usa un entorno de pruebas. Registra los requisitos, una comprobación de éxito y cómo restaurar el estado inicial.",
  decision: "Explica el motivo de la decisión y qué cambio invalidaría sus supuestos.",
  leccion: "Distingue el síntoma de la causa y aporta una señal observable que confirme tu diagnóstico.",
  patron: "Describe cuándo aplicar el patrón, incluye un ejemplo y comprueba su resultado.",
  incident: "Compara el resultado esperado con el observado. Identifica el entorno, la evidencia y el caso de regresión.",
};
const reasons = {
  blocked: "Bloqueo anterior", assisted: "Necesitaste ayuda", new: "Sin validar", independent: "Sin ayuda",
};

export function Practice(props: Props) {
  const [track, setTrack] = useState<Track>("general");
  const [domain, setDomain] = useState("");
  return <section className={s.practice} aria-labelledby="practice-title">
    <div className={s.header}>
      <div>
        <p className={s.caption}>{props.project} · Práctica individual</p>
        <h2 id="practice-title">Tu itinerario de QA</h2>
      </div>
      <label>Objetivo
        <select value={track} onChange={e => setTrack(e.target.value as Track)}>
          <option value="general">Conocer el proyecto</option>
          <option value="functional">Validar el negocio</option>
          <option value="technical">Diagnosticar fallos</option>
        </select>
      </label>
    </div>
    <Route key={JSON.stringify([track, domain])} {...props} track={track} domain={domain} onDomain={setDomain} />
  </section>;
}

function Route({ org, token, project, userId, track, domain, onDomain }: Props & {
  track: Track; domain: string; onDomain: (domain: string) => void;
}) {
  const api = brainApi(token, org, project);
  const query = useQuery({
    queryKey: ["practice", org, project, userId, track, domain],
    queryFn: ({ signal }) => api.learning(track, domain, signal),
    retry: false, gcTime: 0, refetchOnMount: "always",
  });
  const start = useMutation({
    mutationFn: (signature: string) => api.change({ action: "practice", task_signature: signature, track, domain }),
    retry: false,
    onSuccess: () => query.refetch(),
  });
  const path = query.data;
  if (query.isError || (path && path.project !== project)) return <div role="alert" className={s.notice}>
    No se pudo consultar la práctica de este proyecto. <button onClick={() => query.refetch()}>Reintentar</button>
  </div>;
  if (!path) return <p role="status">Revisando las fichas y tus ensayos validados…</p>;
  const { counts, total, steps, current } = path;
  const busy = query.isFetching || start.isPending;
  return <>
    <div className={s.tools}>
      <label>Área
        <select value={domain} disabled={start.isPending} onChange={e => onDomain(e.target.value)}>
          <option value="">Todo el proyecto</option>
          {domain && !path.domains.includes(domain) && <option value={domain}>{domain} · sin fichas</option>}
          {path.domains.map(d => <option key={d}>{d}</option>)}
        </select>
      </label>
      <button disabled={busy} onClick={() => { start.reset(); void query.refetch(); }}>
        <RefreshCw size={15} aria-hidden /> Actualizar ruta
      </button>
    </div>
    {path.partial && <p className={s.notice}>Muestra parcial. Puede faltar información del proyecto fuera de la ventana analizada.</p>}
    <div className={s.layout}>
      <aside>
        <h3>Autonomía validada</h3>
        <p className={s.figure}>{total ? <>{counts.independent} <span>de {total}</span></> : "Sin datos"}</p>
        {total > 0 && <>
          <progress aria-label="Tareas validadas sin ayuda" value={counts.independent} max={total} />
          <dl>{(["blocked", "assisted", "new"] as const).map(key =>
            <div key={key}><dt>{reasons[key]}</dt><dd>{counts[key]}</dd></div>)}</dl>
        </>}
        <p>Cuenta el último resultado que otra persona validó para cada tarea vigente. Si cambia la ficha, tendrás que practicar la nueva versión.</p>
        <p>Las prácticas se registran como ensayos de relevo. Los bloqueos validados se incorporan al seguimiento del proyecto.</p>
      </aside>
      <div>
        {!!steps.length && <>
          <h3>Próximas tareas</h3>
          <p>Primero los bloqueos y las tareas con ayuda. Revisa las fuentes y practica en un entorno de pruebas.</p>
          <ol>{steps.map(({ kind, state, task, source, test, ran_at }, i) => <li key={JSON.stringify(task)}>
            <span aria-hidden className={s.index}>{String(i + 1).padStart(2, "0")}</span>
            <div>
              <p className={s.meta}>{kinds[kind]} · <b data-state={state}>{reasons[state]}</b></p>
              <h4>{source?.title || test}</h4>
              <p>{task.prompt}</p>
              <details><summary>Qué debes demostrar</summary><p>{guidance[kind]}</p></details>
              {source && <ReviewSource source={source} orgId={org} token={token} label="Consultar ficha" readOnly />}
              {task.run_id && <Link href={"/app/autopilot?run=" + encodeURIComponent(task.run_id)} target="_blank" rel="noreferrer">
                Consultar ejecución {ran_at && new Date(ran_at).toLocaleDateString("es-ES")} <ArrowUpRight size={14} aria-hidden />
              </Link>}
            </div>
          </li>)}</ol>
        </>}
        {!total && <p>No hay fichas o incidencias para este objetivo. Prueba otra área o consulta la memoria del equipo.</p>}
        {total > 0 && !steps.length && <h3>Has resuelto sin ayuda todas las tareas de esta selección.</h3>}
        {current ? <Link className={s.resume} href="/app/brain#relevo">
          {current === "draft" ? "Continuar mi ensayo" : "Consultar ensayo enviado"} <ArrowRight size={16} />
        </Link> : path.role === "viewer" ? <p>Para registrar un ensayo necesitas el rol de miembro.</p>
          : !!steps.length && <Button disabled={busy || start.isError} onClick={() => start.mutate(path.task_signature)}>
            {start.isPending ? "Preparando…" : "Iniciar práctica"} <ArrowRight size={16} />
          </Button>}
        {start.error && <p role="alert" className={s.notice}>{start.error.message} Actualiza la ruta antes de continuar.</p>}
      </div>
    </div>
  </>;
}
