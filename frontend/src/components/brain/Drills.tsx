"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight, LockKeyhole } from "lucide-react";
import type { Drill } from "@/lib/api/brain";
import { RecoveryPanel } from "./RecoveryPanel";
import { Worksheet } from "./Worksheet";
import { TaskSource, outcomes, type Scope } from "./Task";
import styles from "./brain.module.css";

const date = (value: string) => new Date(value).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });

function Attempt({ drill, scope }: { drill: Drill; scope: Scope }) {
  const [feedback, setFeedback] = useState("");
  const key = { drill_id: drill.id, version: drill.version, feedback };
  const m = drill.metrics;
  const admin = scope.data.role === "owner" || scope.data.role === "admin";
  return (
    <details className={styles.attempt}>
      <summary>
        {drill.tasks[0]?.solution && "Repetición · "}
        {drill.mine ? "Mi ensayo" : drill.participant} · {date(m ? drill.reviewed_at! : drill.submitted_at!)}
        {m ? ` · ${m.autonomy}% de autonomía` : " · Pendiente de revisión"}
      </summary>
      {drill.comparable === false && <p className={styles.notice}>Repetición no comparable. La fuente cambió antes de validar.</p>}
      {m && <p className={styles.caption}>{m.independent}/{m.total} sin ayuda · {m.minutes} min · {m.interventions} intervenciones · {m.blocked} bloqueadas</p>}
      <ol className={styles.taskList}>{drill.tasks.map((task, i) => {
        const answer = drill.answers[i]!;
        return <li key={i}>
          <div className="min-w-0">
            <TaskSource task={task} scope={scope} />
            <p className="my-2 text-sm text-slate-600">{outcomes[answer.outcome]} · {answer.minutes} min · {answer.interventions} intervenciones</p>
            <p className="whitespace-pre-wrap">{answer.note}</p>
          </div>
        </li>;
      })}</ol>
      {drill.feedback && <p className="mt-3 border-t py-3">{m ? "Validación" : "Revisión anterior"} de {drill.reviewer || "cuenta eliminada"} · {drill.feedback}</p>}
      {!m && drill.mine && scope.data.role !== "viewer" && <button className={styles.secondary} disabled={scope.busy}
        onClick={() => scope.send({ action: "withdraw", drill_id: drill.id, version: drill.version })}>Retirar y editar</button>}
      {!m && !drill.mine && admin && <div className="mt-4 space-y-3">
        <label className={styles.label}>Justificación de la revisión
          <textarea maxLength={800} className={styles.input} value={feedback} onChange={e => setFeedback(e.target.value)} />
        </label>
        <div className={styles.actions}>
          <button className={styles.primary} disabled={scope.busy || !feedback.trim()} onClick={() => scope.send({ ...key, action: "validate" })}>Validar ensayo</button>
          <button className={styles.secondary} disabled={scope.busy || !feedback.trim()} onClick={() => scope.send({ ...key, action: "return" })}>Pedir cambios</button>
        </div>
      </div>}
    </details>
  );
}

function Blockers({ scope }: { scope: Scope }) {
  const { data, busy, send } = scope;
  const admin = data.role === "owner" || data.role === "admin";
  return <section>
    <h2 className={styles.heading}>Bloqueos abiertos <span className={styles.count}>{data.blocker_count}</span></h2>
    {data.blocker_count > data.blockers.length && <p>Se muestran los 20 bloqueos más antiguos.</p>}
    <p>Documenta la solución en <Link className={styles.link} target="_blank" rel="noopener noreferrer"
      href="/app/knowledge?tab=capturar">Conocimiento <ArrowUpRight size={14} /></Link>.
      {" "}{admin ? "Actualiza el panel para vincularla." : "Pide a un responsable que vincule la ficha."}</p>
    {data.blockers.map(b => <div key={b.drill_id + b.task_index} className="mt-3 space-y-3 border-t py-4">
      <TaskSource task={b.task} scope={scope} />
      <p className="whitespace-pre-wrap border-l-2 border-amber-500 pl-3">{b.note}</p>
      {admin && <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
        e.preventDefault();
        const value = new FormData(e.currentTarget).get("source");
        const source = data.sources.find(s => s.id + "/" + s.revision === value);
        if (source) send({ action: "resolve", drill_id: b.drill_id, task_index: b.task_index, item_id: source.id, revision: source.revision });
      }}>
        <label className={styles.label + " min-w-0 sm:flex-1"}>Ficha que resuelve el bloqueo
          <select required name="source" defaultValue="" className={styles.input}>
            <option value="">Elige una ficha</option>
            {data.sources.map(s => <option key={s.id + "/" + s.revision} value={s.id + "/" + s.revision}>{s.title} · v{s.revision} · {s.id.slice(0, 8)}</option>)}
          </select>
        </label>
        <button className={styles.primary} disabled={busy || !data.sources.length}>Vincular y cerrar</button>
      </form>}
    </div>)}
  </section>;
}

function Preview({ scope }: { scope: Scope }) {
  const { data, send, busy } = scope;
  return <div className={styles.preview}>
    <div>
      <p className={styles.caption}>Simulador de relevo</p>
      <h2 className={styles.prompt}>¿Podrías tomar el relevo?</h2>
      <p>{data.tasks.length ?
        "Trabaja en un entorno de pruebas. Anota qué resolviste, cuánto tardaste y cuándo necesitaste ayuda. Otra persona revisará tus respuestas." :
        "Añade un procedimiento, una regla, un flujo, un riesgo, una decisión, una lección o resultados de CI para generar tareas."}</p>
      {data.tasks.length ?
        <button className={styles.primary + " mt-5"} disabled={busy}
          onClick={() => send({ action: "start", task_signature: data.task_signature })}>Iniciar ensayo <ArrowRight size={16} /></button> :
        <Link className={styles.link + " mt-5"} href="/app/knowledge?tab=capturar">Documentar el proyecto <ArrowRight size={16} /></Link>}
    </div>
    {!!data.tasks.length && <ol className={styles.taskList}>
      {data.tasks.map((task, i) => <li key={i}><TaskSource task={task} scope={scope} /></li>)}
    </ol>}
  </div>;
}

export function Drills(scope: Scope) {
  const { data } = scope;
  const current = data.drills.find(d => d.mine && d.state !== "validated");
  const pending = data.drills.filter(d => !d.mine && d.state === "submitted");
  const history = data.drills.filter(d => d.state === "validated");
  return (
    <div className={styles.drills}>
      {pending.length > 0 && <section>
        <h2 className={styles.heading}>Ensayos por revisar <span className={styles.count}>{data.pending_count}</span></h2>
        {data.pending_count > pending.length && <p>Se muestran los 10 envíos más antiguos.</p>}
        {pending.map(d => <Attempt key={d.id + d.version} drill={d} scope={scope} />)}
      </section>}
      {data.blockers.length > 0 && <Blockers scope={scope} />}
      <div>
        {data.role !== "viewer" && data.reviewer_available === false &&
          <p className={styles.notice}>Puedes practicar y guardar tus respuestas. Para validar el ensayo hace falta otra persona con rol de administrador o propietario.</p>}
        {data.role === "viewer" ? <p className="flex items-center gap-2"><LockKeyhole size={16} />Para realizar un ensayo necesitas el rol de miembro.</p>
          : current?.state === "draft" ? <Worksheet key={current.id + current.version} drill={current} scope={scope} />
          : current ? <Attempt drill={current} scope={scope} /> : <Preview scope={scope} />}
      </div>
      <RecoveryPanel scope={scope} active={!!current} />
      {history.length > 0 && <section>
        <h2 className={styles.heading}>Últimos ensayos validados</h2>
        <p className={styles.hint}>La autonomía mide el porcentaje de tareas realizadas sin ayuda. El participante declara los tiempos e intervenciones.</p>
        {history.map(d => <Attempt key={d.id} drill={d} scope={scope} />)}
      </section>}
    </div>
  );
}
