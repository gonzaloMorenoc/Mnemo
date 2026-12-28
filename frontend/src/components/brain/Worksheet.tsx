"use client";

import { useEffect, useRef, useState } from "react";
import { useDraft } from "./useDraft";
import { ArrowLeft, ArrowRight, Check, CircleAlert, Send } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import type { Answer, Drill } from "@/lib/api/brain";
import { Reference, outcomes, taskName, type Scope } from "./Task";
import styles from "./brain.module.css";

function complete(a: Answer | null) {
  return a && a.note.trim() && a.minutes >= 1 && a.minutes <= 1440 && Number.isInteger(a.minutes) &&
    (a.outcome !== "independent" || !a.interventions) &&
    a.interventions >= (a.outcome === "assisted" ? 1 : 0) && a.interventions <= 100 && Number.isInteger(a.interventions);
}

export function Worksheet({ drill, scope }: { drill: Drill; scope: Scope }) {
  const draft = useDraft(drill, scope);
  const { answers, edits, confirmed, stale, valid, online, status } = draft;
  const [index, setIndex] = useState(() => Math.max(0, answers.findIndex(a => !complete(a))));
  const heading = useRef<HTMLHeadingElement>(null);
  const answer = answers[index];
  const done = answers.filter(complete).length;
  const task = drill.tasks[index];
  const key = { drill_id: drill.id, version: confirmed.version };
  const full = done === answers.length;
  const locked = scope.busy || stale || status === "conflict";
  const actionsDisabled = locked || status === "saving" || !online;
  const message = stale || status === "conflict" ? "Conflicto de versiones"
    : status === "saving" ? "Guardando…"
    : !online ? "Sin conexión" : status === "failed" ? "Guardado sin confirmar"
    : edits ? "Cambios sin guardar" : confirmed.answers.length ? "Borrador guardado" : "Sin respuestas";
  const ready = index === answers.length - 1;

  useEffect(() => {
    if (!edits) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [edits]);

  function edit(value: Answer) {
    draft.edit(answers.map((a, i) => i === index ? value : a));
  }
  function selectTask(next: number) {
    setIndex(next);
    heading.current?.focus();
  }
  return <section>
    <div className={styles.sectionHeader}>
      <div>
        <h2 className={styles.heading}>{drill.tasks[0]?.solution ? "Repetición de una tarea" : "Mi ensayo"}</h2>
        <p className={styles.hint}>{done} de {answers.length} tareas registradas</p>
        <p role="status" className={styles.hint}>{message}
          {confirmed.draft_saved_at && <> · Última confirmación{" "}
            <time dateTime={confirmed.draft_saved_at}>{new Date(confirmed.draft_saved_at).toLocaleString("es-ES",
              { dateStyle: "short", timeStyle: "medium" })}</time></>}
        </p>
      </div>
      <div className={styles.actions}>
        <AlertDialog>
          <AlertDialogTrigger className={styles.discard} disabled={actionsDisabled}>Descartar</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>¿Descartar el ensayo?</AlertDialogTitle>
            <AlertDialogDescription>Se borrarán las respuestas de este ensayo, incluidas las guardadas.</AlertDialogDescription>
            <div className="mt-5 flex justify-end gap-3">
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction disabled={actionsDisabled} className="bg-red-700 hover:bg-red-800"
                onClick={() => scope.send({ action: "discard", ...key })}>Descartar ensayo</AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
        <button className={styles.secondary} disabled={!draft.canSave}
          onClick={draft.save}>{status === "failed" ? "Reintentar guardado" : "Guardar borrador"}</button>
      </div>
    </div>
    {drill.feedback && <p className={styles.notice}>Revisión de {drill.reviewer} · {drill.feedback}</p>}
    {!stale && status === "conflict" && <p role="alert" className={styles.notice}>
      El borrador cambió en otra sesión. Copia tus notas y pulsa «Actualizar» para consultar la versión guardada.
    </p>}
    {!stale && status === "failed" && online && <p role="alert" className={styles.notice}>
      No se pudo confirmar el guardado. Conservamos tus cambios en esta pestaña. Reintenta antes de salir.
    </p>}
    {!online && edits && <p className={styles.notice}>Mantén abierta esta pestaña. Volveremos a intentar el guardado cuando recuperes la conexión.</p>}
    {stale && <div role="alert" className={styles.notice}>
      El borrador guardado cambió en otra sesión. Copia tus notas antes de cargar la versión nueva.
      {" "}<button className={styles.link} onClick={draft.loadSaved}>Cargar versión guardada</button>
    </div>}
    <div className={styles.worksheet}>
      <nav className={styles.path} aria-label="Tareas del ensayo">
        <p className={styles.caption}>Recorrido</p>
        <ol>{drill.tasks.map((t, i) => {
          const label = taskName(t, scope.data);
          const completed = complete(answers[i]);
          const status = completed ? outcomes[answers[i]!.outcome] : answers[i] ? "En curso" : "Pendiente";
          return <li key={i}>
            <button type="button" aria-current={index === i ? "step" : undefined}
              aria-label={`Tarea ${i + 1} · ${label} · ${status}`} onClick={() => selectTask(i)}>
              <span className={styles.step} data-done={!!completed} data-blocked={answers[i]?.outcome === "blocked"}>
                {answers[i]?.outcome === "blocked" ? <CircleAlert size={18} /> : completed ? <Check size={16} /> : i + 1}
              </span>
              <span>{label}<small>{status}</small></span>
            </button>
          </li>;
        })}</ol>
      </nav>
      <div className={styles.exercise}>
        <p className={styles.caption}>Tarea {index + 1} / {answers.length}</p>
        <h3 ref={heading} tabIndex={-1} className={styles.prompt}>{task.prompt}</h3>
        <Reference key={index} task={task} scope={scope} />
        <fieldset className="mt-6 min-w-0">
          <legend className={styles.label}>Resultado</legend>
          <div className={styles.choices}>
            {(Object.keys(outcomes) as Answer["outcome"][]).map(outcome =>
              <label key={outcome}>
                <input type="radio" disabled={locked} name="outcome" checked={answer?.outcome === outcome}
                  onChange={() => edit({ outcome, note: answer?.note ?? "", minutes: answer?.minutes ?? 0,
                    interventions: outcome === "independent" ? 0 : answer?.interventions ?? 0 })} />
                {outcomes[outcome]}
              </label>)}
          </div>
          {answer && <div className="mt-5 space-y-4">
            <div className={styles.numbers}>
              <label className={styles.label}>Minutos empleados
                <input type="number" readOnly={locked} inputMode="numeric" min={1} max={1440} placeholder="1–1440" className={styles.input} value={answer.minutes || ""}
                  onChange={e => edit({ ...answer, minutes: Number(e.target.value) })} />
              </label>
              {(answer.outcome !== "independent" || answer.interventions > 0) && <label className={styles.label}>Intervenciones
                <input type="number" readOnly={locked} inputMode="numeric" min={answer.outcome === "assisted" ? 1 : 0} max={answer.outcome === "independent" ? 0 : 100}
                  placeholder={answer.outcome === "assisted" ? "1–100" : "0–100"} className={styles.input}
                  value={answer.interventions || ""} onChange={e => edit({ ...answer, interventions: Number(e.target.value) })} />
              </label>}
            </div>
            <label className={styles.label}>{answer.outcome === "blocked" ? "¿Qué te impidió continuar?" : "Evidencia y resultado"}
              <textarea readOnly={locked} rows={4} maxLength={800} className={styles.input} value={answer.note}
                placeholder="Evita incluir datos personales, tokens o contraseñas."
                onChange={e => edit({ ...answer, note: e.target.value })} />
            </label>
          </div>}
        </fieldset>
        {answer?.outcome === "independent" && answer.interventions !== 0 ?
          <p role="alert" className={styles.notice}>Pon las intervenciones a cero o indica que recibiste ayuda.</p> :
          !valid ? <p role="alert" className={styles.notice}>Usa minutos enteros de 1 a 1440 e intervenciones de 0 a 100.</p> :
          answer && !complete(answer) && <p className={styles.hint}>Puedes guardar la tarea incompleta. Para enviarla, indica los minutos{answer.outcome === "assisted" && ", al menos una intervención"} y el resultado por escrito.</p>}
        <div className={styles.controls}>
          <button type="button" className={styles.link} disabled={!index} onClick={() => selectTask(index - 1)}><ArrowLeft size={16} />Anterior</button>
          {full || ready ? <button className={styles.primary} disabled={actionsDisabled || !full}
            onClick={() => scope.send({ action: "submit", answers, ...key })}>Enviar a revisión <Send size={15} /></button> :
            <button className={styles.primary} onClick={() => selectTask(index + 1)}>Siguiente <ArrowRight size={16} /></button>}
        </div>
        {ready && !full && !!complete(answer) && <button className={styles.link} onClick={() => selectTask(answers.findIndex(a => !complete(a)))}>
          <CircleAlert size={15} /> Ir a la primera tarea incompleta
        </button>}
      </div>
    </div>
  </section>;
}
