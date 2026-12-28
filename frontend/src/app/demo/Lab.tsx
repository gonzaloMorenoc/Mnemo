import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { compareContracts } from "@/components/brain/openapi";
import type { Scenario } from "./story";
import s from "./demo.module.css";
import l from "./lab.module.css";

export const views = {
  entrega: "Entrega", contrato: "OpenAPI", memoria: "Cronología", equipo: "Onboarding", copiloto: "Copiloto QA",
};
export type View = keyof typeof views;

const cases = {
  comercio: { path: "/refunds", field: "idempotencyKey", regression: "retryAfterTimeout",
    missing: "El cliente antiguo puede duplicar un abono al reintentar sin clave.",
    control: "Repetir la solicitud tras perder la respuesta y comprobar un único abono.",
    distractor: "Comprobar el color del botón de devolución." },
  banca: { path: "/transfers", field: "reservationId", regression: "atomicReservation",
    missing: "Dos órdenes pueden usar el mismo saldo si no identifican la reserva.",
    control: "Enviar dos órdenes a la vez y verificar que solo se reserva saldo para una.",
    distractor: "Enviar dos órdenes en momentos distintos y revisar el extracto." },
  seguros: { path: "/settlements", field: "claimId", regression: "oneDeductiblePerClaim",
    missing: "Sin identificar el parte, cada factura puede consumir otra franquicia.",
    control: "Liquidar las dos facturas del mismo parte y comprobar una sola franquicia.",
    distractor: "Liquidar una factura por parte y comprobar los importes." },
};

function contract(path: string, field: string, candidate: boolean) {
  const schema = { type: "object", properties: { [field]: { type: "string" } }, required: candidate ? [field] : [] };
  return JSON.stringify({ openapi: "3.0.3", info: { title: "Demo", version: candidate ? "2" : "1" },
    paths: {
      [path]: { post: { requestBody: { required: true, content: { "application/json": { schema } } },
        responses: { "200": { description: "OK" } } } },
      ...(!candidate && { [path + "/legacy"]: { post: { responses: { "200": { description: "OK" } } } } }),
    } }, null, 2);
}

type Props = {
  scenario: Scenario; view: View | null; answer?: number;
  open: (view: View) => void; run: (id: string) => void; practice: () => void;
};

export function Lab({ scenario, view, open, run, practice, answer }: Props) {
  const { notes, families, initialRun, correctedRun, runs, projects } = scenario;
  const item = cases[scenario.slug];
  const initial = runs.find(r => r.id === initialRun)!;
  const corrected = runs.find(r => r.id === correctedRun)!;
  const mobile = runs.find(r => r.project === 1 && r.incomplete)!;
  const [decision, decide] = useState<number>();
  const [compared, compare] = useState(false);
  const [selected, select] = useState<string[]>([]);
  const [track, setTrack] = useState(0);
  const [technical, setTechnical] = useState<boolean>();
  const [question, ask] = useState(0);
  if (!view) return null;
  const before = contract(item.path, item.field, false);
  const after = contract(item.path, item.field, true);
  const changes = compared ? compareContracts(before, after) : [];
  const questions = [
    { title: notes[0].question, body: notes[0].body, source: notes[0].title + " · v1", view: "memoria" },
    { title: "¿Qué demuestra la corrección web?", body: scenario.evidence, source: correctedRun, view: "entrega" },
    { title: "¿Qué falta por verificar en móvil?", body: mobile.total + " resultados recibidos. " + families[mobile.failures[0]].fix,
      source: mobile.id, view: "entrega" },
  ] as const;
  const reply = questions[question];
  const attempts = [answer === undefined ? undefined : answer === scenario.correct, technical];
  const recommended = attempts.findIndex(done => done === false);
  const next = recommended >= 0 ? recommended : attempts.findIndex(done => done === undefined);
  const status = (done?: boolean) => done === undefined ? "Pendiente" : done ? "Resuelta" : "Repetir";
  return <section className={l.lab}>
    <small className={s.caption}>{scenario.company} · Simulación de QA</small>
    <h1 tabIndex={-1}>{view === "entrega" ? "¿Qué publicarías hoy?" : views[view]}</h1>
    <div role="group" aria-label="Análisis del caso" className={l.tabs}>
      {(Object.keys(views) as View[]).map(key => <button key={key} aria-pressed={key === view}
        onClick={() => open(key)}>{views[key]}</button>)}
    </div>
    {view === "entrega" && <div className={s.columns}>
      <section>
        <small>Resultados recibidos · 16 dic</small>
        {[initial, corrected, mobile].map(r => <button key={r.id} className={s.row} onClick={() => run(r.id)}>
          <span>{projects[r.project]} · {r.id} ↗<br/><time>{r.date}</time></span>
          <span className={l.result} data-state={r.incomplete ? "partial" : r.failures.length ? "fail" : "pass"}>
            {r.incomplete ? "Incompleta" : r.failures.length ? "Bloqueada" : "Verificada"}<br/>
            {r.total - r.failures.length} / {r.total} superadas
          </span>
        </button>)}
        <p>La web incorpora {item.regression}. La aplicación móvil tiene su propio ciclo de pruebas.</p>
      </section>
      <article>
        <small>Tu decisión · Sin publicación real</small>
        <h2>¿Qué versión tiene evidencia suficiente?</h2>
        {["Las dos versiones", "Solo la web corregida", "Solo la aplicación móvil"].map((label, i) =>
          <button key={label} className={s.row} aria-pressed={decision === i} onClick={() => decide(i)}>{label}</button>)}
        {decision !== undefined && <div role="status"><h2>{decision === 1 ? "Decisión respaldada" : "Revisa la evidencia"}</h2>
          <p>{scenario.evidence} El informe {mobile.id} está incompleto. Mantén móvil en revisión.</p>
          <button className={s.primary} onClick={() => open("contrato")}>Analizar el siguiente cambio <ArrowRight size={16}/></button>
        </div>}
      </article>
    </div>}
    {view === "contrato" && <div className={s.columns}>
      <section>
        <small>Próxima versión · OpenAPI 3.0</small>
        <h2>POST {item.path}</h2>
        <p>{item.missing} Compara dos contratos ficticios y decide qué pruebas repetir.</p>
        {[before, after].map((text, i) => <details key={i}><summary>{i ? "Candidata · v2" : "Publicada · v1"}</summary>
          <pre className={l.code}>{text}</pre></details>)}
        <button className={s.primary} onClick={() => compare(true)}>Comparar contratos</button>
      </section>
      <article>
        <small>Impacto en QA</small>
        {!compared ? <p>La comparación se ejecuta en tu navegador. No modifica la memoria del proyecto.</p> : <>
          <div role="status"><h2>{changes.length} posibles incompatibilidades</h2>
            {changes.map(c => <p key={c.operation}><b>{c.operation}</b><br/>{c.reason}</p>)}</div>
          <h3>Plan de regresión · {selected.length} de 3</h3>
          {[item.regression, "sin_" + item.field, "cliente_legacy"].map((name, i) =>
            <label key={name} className={l.check}><input type="checkbox" checked={selected.includes(name)}
              onChange={e => select(e.target.checked ? [...selected, name] : selected.filter(t => t !== name))} />
              <span><b>{name}</b><br/>{[item.control, "Comprobar el rechazo de una petición sin el campo obligatorio.", "Revisar clientes que aún usan la ruta retirada."][i]}</span>
            </label>)}
          <p>Solo {item.regression} tiene evidencia en {correctedRun}. Las otras dos pruebas son propuestas para v2.</p>
          <button onClick={() => open("memoria")}>Revisar la ficha antes de cambiarla →</button>
        </>}
      </article>
    </div>}
    {view === "memoria" && <div className={s.columns}>
      <section>
        <small>Cronología · {notes[0].domain}</small>
        <h2>{notes[0].title}</h2>
        <ol className={l.timeline}>
          <li><b>v1 · Regla inicial</b><p>{notes[0].body}</p></li>
          <li><button onClick={() => run(initialRun)}>{initial.date} · {initialRun} ↗</button><p>{families[0].reason}</p></li>
          <li><b>v2 · {notes[1].title}</b><p>{notes[1].body}</p></li>
          <li><button onClick={() => run(correctedRun)}>{corrected.date} · {correctedRun} ↗</button><p>{scenario.evidence}</p></li>
        </ol>
      </section>
      <article>
        <small>Salud del conocimiento</small>
        <h2>Falta evidencia en móvil</h2>
        <p>La ficha web tiene una prueba posterior a la corrección. La última ejecución móvil no permite cerrar el riesgo.</p>
        <button onClick={() => run(mobile.id)}>Investigar {mobile.id} ↗</button>
        <p>La próxima versión del contrato sigue pendiente de revisión. No se ha actualizado la ficha.</p>
        <button className={s.primary} onClick={() => open("equipo")}>Comprobar el relevo →</button>
      </article>
    </div>}
    {view === "equipo" && <div className={s.columns}>
      <section>
        <small>Dependencia del equipo · {notes[0].domain}</small>
        <h2>Una sola persona autónoma</h2>
        <p>En la v2, una de las tres personas evaluadas completó la tarea sin ayuda. Tu práctica no cambia este historial simulado.</p>
        <p>{next < 0 ? "Has completado las dos prácticas. Contrasta tus decisiones con el copiloto." :
          (recommended >= 0 ? "Conviene repetir el itinerario " : "Te recomendamos el itinerario ") +
          (next ? "técnico para comprobar la regresión." : "funcional para revisar la regla de negocio.")}</p>
        <small>Elige tu itinerario</small>
        {["Funcional", "Técnico"].map((name, i) => <button key={name} className={s.row} aria-pressed={track === i}
          onClick={() => setTrack(i)}>{name}<span>{status(attempts[i])}</span></button>)}
      </section>
      <article>
        <small>{attempts[track] === false ? "Refuerzo recomendado" : attempts[track] ? "Práctica completada" : "Primera práctica"}</small>
        <h2>{track ? "¿Qué prueba protege la corrección?" : scenario.question}</h2>
        {track === 0 ? <button className={s.primary} onClick={practice}>Practicar el relevo →</button> :
          [item.control, item.distractor].map(text => <button key={text} className={s.row}
            aria-pressed={technical === (text === item.control)} onClick={() => setTechnical(text === item.control)}>{text}</button>)}
        {attempts[track] !== undefined && <div role="status">
          <p>{attempts[track] ? scenario.evidence : notes[1].body}</p>
          {attempts[track] && !attempts[1 - track] && <button onClick={() => setTrack(1 - track)}>Practicar el otro itinerario →</button>}
          <button onClick={() => open("copiloto")}>Consultar al copiloto →</button>
        </div>}
      </article>
    </div>}
    {view === "copiloto" && <div className={s.columns}>
      <section><small>Copiloto QA · Respuestas preparadas</small>
        <h2>Pregunta sobre el caso</h2>
        {questions.map((q, i) => <button key={q.title} className={s.row} aria-pressed={question === i}
          onClick={() => ask(i)}>{q.title}</button>)}
        <p>Esta simulación funciona sin conexión a un modelo de IA.</p>
      </section>
      <article aria-live="polite">
        <small>{question === 2 ? projects[1] : projects[0]}</small>
        <h2>{reply.title}</h2><p>{reply.body}</p>
        <button onClick={() => question ? run(reply.source) : open(reply.view)}>Fuente · {reply.source} ↗</button>
      </article>
    </div>}
  </section>;
}
