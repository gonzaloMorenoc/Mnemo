"use client";

import Link from "next/link";
import { useState } from "react";
import { ClipboardCheck, LockKeyhole } from "lucide-react";
import type { Answer, Brain, Command, Drill, Task } from "@/lib/api/brain";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ReviewSource } from "@/components/knowledge/KnowledgeInsights";

type Props = {
  data: Brain; orgId: string; token: string; busy: boolean; send: (command: Command) => void;
};
const input = "mt-1 w-full min-w-0 rounded-lg border border-zinc-300 bg-white p-2 text-sm";
const outcomes = { independent: "Sin ayuda", assisted: "Con ayuda", blocked: "Bloqueada" };
const link = "text-sm font-semibold text-blue-700 underline underline-offset-2";
const date = (value: string) => new Date(value).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });

function TaskSource({ task, scope }: { task: Task; scope: Props }) {
  const source = scope.data.sources.find(s => s.id === task.item_id);
  return (
    <div className="space-y-1">
      <p className="font-medium">{task.prompt}</p>
      {task.run_id ? <Link className={link} href={`/app/autopilot?run=${encodeURIComponent(task.run_id)}`}>
        Ver ejecución · {task.run_id.slice(0, 8)}
      </Link> : source && source.revision === task.revision ?
        <ReviewSource source={source} orgId={scope.orgId} token={scope.token} /> :
        <p className="text-xs text-amber-800">La versión {task.revision} de la ficha {task.item_id?.slice(0, 8)} cambió o quedó fuera de la vista. Comprueba la referencia.</p>}
    </div>
  );
}

function Worksheet({ drill, scope }: { drill: Drill; scope: Props }) {
  const [answers, setAnswers] = useState(() => drill.tasks.map((_, i) => drill.answers[i] ?? null));
  const key = { drill_id: drill.id, version: drill.version };
  function edit(index: number, answer: Answer | null) {
    setAnswers(answers.map((a, i) => i === index ? answer : a));
  }
  const done = answers.filter(a => a && a.note.trim() && a.minutes >= 1 && a.minutes <= 1440 &&
    a.interventions >= (a.outcome === "assisted" ? 1 : 0) && a.interventions <= 100 &&
    Number.isInteger(a.minutes) && Number.isInteger(a.interventions)).length;
  const valid = done === answers.filter(Boolean).length;
  return (
    <div className="space-y-5">
      <div>
        <h3 className="font-semibold">Mi ensayo · {done} de {answers.length} tareas registradas</h3>
        <p className="mt-1 text-xs text-zinc-600">Guarda antes de salir. Registra evidencias sin datos personales ni secretos. Al enviar, otra persona con rol administrador o propietario revisará tus respuestas.</p>
      </div>
      {drill.feedback && <p className="rounded-lg bg-amber-50 p-3">Revisión de {drill.reviewer} · {drill.feedback}</p>}
      {drill.tasks.map((task, i) => {
        const answer = answers[i];
        return (
          <fieldset key={i} disabled={scope.busy} className="min-w-0 space-y-3 rounded-xl border p-4">
            <legend className="px-1 text-xs font-semibold text-zinc-500">Tarea {i + 1}</legend>
            <TaskSource task={task} scope={scope} />
            <label className="block text-xs">Resultado
              <select className={input} value={answer?.outcome ?? ""} onChange={e => {
                const outcome = e.target.value as Answer["outcome"] | "";
                edit(i, outcome ? {
                  outcome, note: answer?.note ?? "", minutes: answer?.minutes ?? 0,
                  interventions: outcome === "independent" ? 0 : answer?.interventions ?? 0,
                } : null);
              }}>
                <option value="">Pendiente</option>
                {Object.entries(outcomes).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
            </label>
            {answer && <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs">Minutos empleados (1–1440)
                  <input type="number" min={1} max={1440} className={input} value={answer.minutes || ""}
                    onChange={e => edit(i, { ...answer, minutes: Number(e.target.value) })} />
                </label>
                {answer.outcome !== "independent" && <label className="text-xs">Intervenciones ({answer.outcome === "assisted" ? 1 : 0}–100)
                  <input type="number" min={answer.outcome === "assisted" ? 1 : 0} max={100} className={input}
                    value={answer.interventions} onChange={e => edit(i, { ...answer, interventions: Number(e.target.value) })} />
                </label>}
              </div>
              <label className="block text-xs">{answer.outcome === "blocked" ? "¿Qué te impidió continuar?" : "Evidencia y resultado"}
                <textarea className={input} maxLength={800} value={answer.note}
                  onChange={e => edit(i, { ...answer, note: e.target.value })} />
              </label>
            </>}
          </fieldset>
        );
      })}
      {!valid && <p className="text-amber-800">Completa los minutos, las intervenciones y la evidencia de cada resultado seleccionado.</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={scope.busy || done !== answers.length} onClick={() => scope.send({ action: "submit", answers, ...key })}>Enviar a revisión</Button>
        <Button variant="outline" disabled={scope.busy || !valid} onClick={() => scope.send({ action: "save", answers, ...key })}>Guardar borrador</Button>
        <Button variant="ghost" disabled={scope.busy} onClick={() => {
          if (window.confirm("¿Descartar el ensayo y todas tus respuestas?")) scope.send({ action: "discard", ...key });
        }}>Descartar</Button>
      </div>
    </div>
  );
}

function Attempt({ drill, scope }: { drill: Drill; scope: Props }) {
  const [feedback, setFeedback] = useState("");
  const key = { drill_id: drill.id, version: drill.version, feedback };
  const m = drill.metrics;
  return (
    <details className="rounded-xl border bg-white p-4">
      <summary className="cursor-pointer font-semibold">
        {drill.mine ? "Mi ensayo" : drill.participant} · {date(drill.reviewed_at && m ? drill.reviewed_at : drill.submitted_at!)}
        {m ? ` · ${m.autonomy}% de autonomía` : " · Pendiente de revisión"}
      </summary>
      {m && <p className="mt-3 rounded-lg bg-slate-50 p-3">{m.independent}/{m.total} sin ayuda · {m.minutes} min · {m.interventions} intervenciones · {m.blocked} bloqueadas</p>}
      {drill.tasks.map((task, i) => {
        const answer = drill.answers[i]!;
        return <div key={i} className="mt-3 space-y-2 border-t pt-3">
          <TaskSource task={task} scope={scope} />
          <p className="text-zinc-600">{outcomes[answer.outcome]} · {answer.minutes} min · {answer.interventions} intervenciones</p>
          <p className="whitespace-pre-wrap">{answer.note}</p>
        </div>;
      })}
      {drill.feedback && <p className="mt-3 border-t pt-3">{m ? "Validación" : "Revisión anterior"} de {drill.reviewer} · {drill.feedback}</p>}
      {!m && drill.mine && <Button className="mt-4" variant="outline" disabled={scope.busy}
        onClick={() => scope.send({ action: "withdraw", drill_id: drill.id, version: drill.version })}>Retirar y editar</Button>}
      {!m && !drill.mine && <div className="mt-4 space-y-2">
        <label className="block">Justificación de la revisión
          <textarea maxLength={800} className={input} value={feedback} onChange={e => setFeedback(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={scope.busy || !feedback.trim()} onClick={() => scope.send({ ...key, action: "validate" })}>Validar ensayo</Button>
          <Button variant="outline" disabled={scope.busy || !feedback.trim()} onClick={() => scope.send({ ...key, action: "return" })}>Pedir cambios</Button>
        </div>
      </div>}
    </details>
  );
}

export function Drills(scope: Props) {
  const { data, busy, send } = scope;
  const current = data.drills.find(d => d.mine && d.state !== "validated");
  const pending = data.drills.filter(d => !d.mine && d.state === "submitted");
  const history = data.drills.filter(d => d.state === "validated");
  const admin = data.role === "owner" || data.role === "admin";
  return (
    <div className="space-y-5 text-sm [overflow-wrap:anywhere]">
      {data.blockers.length > 0 && <Card className="space-y-3">
        <h2 className="font-semibold">Bloqueos abiertos · {data.blocker_count}</h2>
        {data.blocker_count > data.blockers.length && <p>Se muestran los 20 bloqueos más antiguos.</p>}
        <p>Documenta la solución en <Link className={link} href="/app/knowledge?tab=capturar">Conocimiento</Link> y actualiza el panel para vincularla.</p>
        {data.blockers.map(b => <div key={b.drill_id + b.task_index} className="space-y-2 border-t pt-3">
          <TaskSource task={b.task} scope={scope} />
          <p>{b.note}</p>
          {admin && <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
            e.preventDefault();
            const source = data.sources.find(s => s.id === new FormData(e.currentTarget).get("source"));
            if (source) send({ action: "resolve", drill_id: b.drill_id, task_index: b.task_index, item_id: source.id, revision: source.revision });
          }}>
            <label className="min-w-0 flex-1 text-xs">Ficha que resuelve el bloqueo
              <select required name="source" defaultValue="" className={input}>
                <option value="">Elige una ficha</option>
                {data.sources.map(s => <option key={s.id} value={s.id}>{s.title} · v{s.revision}</option>)}
              </select>
            </label>
            <Button disabled={busy || !data.sources.length}>Vincular y cerrar</Button>
          </form>}
        </div>)}
      </Card>}
      {pending.length > 0 && <Card className="space-y-3">
        <h2 className="font-semibold">Ensayos por revisar · hasta 10 pendientes</h2>
        {pending.map(d => <Attempt key={d.id + d.version} drill={d} scope={scope} />)}
      </Card>}
      <Card className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><ClipboardCheck size={20} />Simulador de relevo</h2>
        {data.role === "viewer" ? <p className="flex items-center gap-2"><LockKeyhole size={16} />Tu rol permite consultar el panel. Para realizar un ensayo necesitas el rol de miembro.</p>
          : current?.state === "draft" ? <Worksheet key={current.id + current.version} drill={current} scope={scope} />
          : current ? <Attempt drill={current} scope={scope} /> : <>
            <p>Comprueba si puedes hacerte cargo del proyecto. Realiza las tareas en un entorno de pruebas, registra las ayudas y pide a otra persona con rol administrador o propietario que valide el ensayo.</p>
            {data.tasks.length ? <ol className="space-y-3">
              {data.tasks.map((task, i) => <li className="rounded-xl bg-slate-50 p-3" key={i}><TaskSource task={task} scope={scope} /></li>)}
            </ol> : <p>Añade un procedimiento, una regla, un flujo, un riesgo, una decisión, una lección o resultados de CI para generar tareas.</p>}
            <Button disabled={busy || !data.tasks.length} onClick={() => send({ action: "start" })}>Iniciar ensayo</Button>
          </>}
      </Card>
      {history.length > 0 && <Card className="space-y-3">
        <h2 className="font-semibold">Últimos ensayos validados</h2>
        <p className="text-zinc-600">Autonomía = tareas realizadas sin ayuda entre todas las tareas del ensayo. Los tiempos e intervenciones los registra el participante.</p>
        {history.map(d => <Attempt key={d.id} drill={d} scope={scope} />)}
      </Card>}
    </div>
  );
}
