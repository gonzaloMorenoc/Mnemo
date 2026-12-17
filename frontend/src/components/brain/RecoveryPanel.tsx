import { ReportDownload } from "./ReportDownload";
import type { Answer } from "@/lib/api/brain";
import { outcomes, Reference, taskName, type Scope } from "./Task";
import s from "./brain.module.css";

const states = {
  open: "Sin solución vigente", ready: "Por repetir", pending: "En curso",
  changed: "No comparable", compared: "Comparación validada",
};

function Result({ answer, date }: { answer: Omit<Answer, "note">; date: string }) {
  return <div>
    <p className={s.caption}>{new Date(date).toLocaleDateString("es-ES")}</p>
    <strong>{outcomes[answer.outcome]}</strong>
    <p>{answer.minutes} min · {answer.interventions} intervenciones</p>
  </div>;
}

export function RecoveryPanel({ scope, active }: { scope: Scope; active: boolean }) {
  const { data, busy, send } = scope;
  const report = data.recovery;
  if (data.role === "member" && data.repeat_options?.length && !active) {
    return <section>
      <h2 className={s.heading}>Repetir una tarea documentada</h2>
      <p className={s.hint}>Prueba la solución sin consultar la respuesta anterior. Una tercera persona revisará tu resultado.</p>
      {data.repeat_options.map(({ drill_id, task_index, item_id, revision, title, task }) =>
        <div key={drill_id + task_index} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <div className="min-w-0 flex-1 basis-64">
            <p className={s.caption}>{title} · v{revision}</p>
            <p>{task.prompt}</p>
          </div>
          <button type="button" className={s.secondary} disabled={busy}
            onClick={() => send({ action: "repeat", drill_id, task_index, item_id, revision })}>
            Repetir tarea
          </button>
        </div>)}
    </section>;
  }
  if (!report || !["admin", "owner"].includes(data.role)) return null;
  if (!report.total) return <section>
    <h2 className={s.heading}>Informe de relevo</h2>
    <p className={s.hint}>Aún no hay tareas bloqueadas en los ensayos validados.</p>
    <ReportDownload scope={scope} />
  </section>;
  const { compared, total, recovered, changed } = report;
  return <section aria-labelledby="recovery-title">
    <div className={s.sectionHeader}>
      <h2 id="recovery-title" className={s.heading}>¿Funcionó la solución?</h2>
      <ReportDownload scope={scope} />
    </div>
    <div className="my-4 grid gap-4 rounded-xl bg-[#eaf0ff] p-5 sm:grid-cols-2">
      <div>
        <p className={s.caption}>Resueltas sin ayuda</p>
        <p className="font-display text-3xl">{compared ? `${recovered} de ${compared} · ${Math.round(100 * recovered / compared)} %` : "Sin datos"}</p>
      </div>
      <div>
        <p className={s.caption}>Bloqueos con repetición comparable</p>
        <p className="font-display text-3xl">{compared} de {total}</p>
      </div>
    </div>
    <p className={s.hint}>{total - compared - changed} pendientes · {changed} no comparables.
      {" "}Solo cuenta la primera repetición comparable validada de cada tarea. Los tiempos son declarados.</p>
    {total > report.items.length && <p>Se muestran {report.items.length} de {total} tareas.</p>}
    {report.items.map(pair => <details className={s.attempt} key={pair.drill_id + pair.task_index}>
      <summary>{taskName(pair.task, data)} · {states[pair.status]}{pair.status === "compared" && pair.result && " · " + outcomes[pair.result.outcome]}</summary>
      <p className="my-3">{pair.task.prompt}</p>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <h3 className="font-semibold">Tarea original</h3>
          <Result answer={pair.original} date={pair.original_date} />
          <Reference task={pair.task} scope={scope} />
        </div>
        {pair.solution && <div className="min-w-0 space-y-2">
          <h3 className="font-semibold">Repetición · Solución v{pair.solution.revision}</h3>
          {pair.result && pair.repeat_date && <Result answer={pair.result} date={pair.repeat_date} />}
          {!pair.current && <p className={s.notice}>La solución cambió o dejó de estar disponible.</p>}
          <Reference task={{ ...pair.solution, prompt: pair.task.prompt }} scope={scope} />
        </div>}
      </div>
    </details>)}
  </section>;
}
