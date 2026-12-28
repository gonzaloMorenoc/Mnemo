import { ArrowUpRight, Download } from "lucide-react";
import { downloadReport, reportHtml } from "@/components/brain/report";
import type { ExecutiveReport } from "@/lib/api/brain";
import { scenarios } from "./scenarios";
import type { Scenario } from "./story";
import s from "./demo.module.css";

// Historial ficticio del equipo, independiente de las respuestas del visitante.
const examples = {
  comercio: { recovered: 7, assisted: 2, blocked: 1, ready: 2, before_minutes: 286, after_minutes: 145, before_help: 17, after_help: 3 },
  banca: { recovered: 4, assisted: 1, blocked: 0, ready: 1, before_minutes: 102, after_minutes: 74, before_help: 9, after_help: 2 },
  seguros: { recovered: 5, assisted: 2, blocked: 1, ready: 0, before_minutes: 180, after_minutes: 128, before_help: 13, after_help: 4 },
};

function sampleReport(scenario: Scenario): ExecutiveReport {
  const values = examples[scenario.slug];
  const compared = values.recovered + values.assisted + values.blocked;
  return { ...values, compared, total: compared + values.ready + 2, unresolved: 1, pending: 1,
    open_blockers: values.blocked + 1, changed: 0, outdated: 0,
    project: scenario.company + " · " + scenario.projects[0], project_id: scenario.slug,
    generated_at: "2026-12-16T17:00:00Z" };
}

type Props = {
  scenario: Scenario; onAnalysis: () => void; answer?: number; onRun: (id: string) => void; onRetry: () => void;
};

export function Impact({ scenario, answer, onRun, onRetry, onAnalysis }: Props) {
  const { initialRun, correctedRun, families, runs, correct, answers } = scenario;
  const mobile = runs.find(r => r.project === 1 && r.incomplete);
  const report = sampleReport(scenario);
  return <>
    <small className={s.caption}>{scenario.company} · Simulación con datos ficticios</small>
    <h1 tabIndex={-1}>Qué cambió en el proyecto</h1>
    <div className={s.columns + " " + s.impact}>
      <section>
        <small>01 · Fallo detectado</small>
        <h2>{families[0].title}</h2>
        <p>{families[0].reason}</p>
        <button onClick={() => onRun(initialRun)}>Revisar {initialRun} · {families[0].test} <ArrowUpRight size={15}/></button>
        <hr />
        <small>02 · Prueba de regresión</small>
        <h2>Web verificada</h2>
        <p>{scenario.evidence}</p>
        <button onClick={() => onRun(correctedRun)}>Ver evidencia · {correctedRun} <ArrowUpRight size={15}/></button>
        {mobile && <button onClick={() => onRun(mobile.id)}>Móvil sin confirmar · {mobile.id} <ArrowUpRight size={15}/></button>}
      </section>
      <article>
        <small>03 · Decisión de relevo</small>
        <h2>{answer === undefined ? "Decisión pendiente" : answer === correct ? "Relevo superado" : scenario.retry}</h2>
        <p>{scenario.question}</p>
        {answer !== undefined && <>
          <b>Tu decisión</b><p>{answers[answer]}</p>
          <b>Criterio del equipo</b><p>{scenario.notes[1].body}</p>
        </>}
        <button className={s.primary} onClick={onRetry}>{answer === undefined ? "Ensayar el relevo" : "Volver a practicar"}</button>
      </article>
    </div>
    <section className={s.team}>
      <small className={s.caption}>Historial simulado · {scenario.projects[0]}</small>
      <h2>¿Qué pudo resolver el equipo sin ayuda?</h2>
      <p>En este ejemplo, otros QA repitieron {report.compared} de {report.total} tareas bloqueadas.
        Tu respuesta no modifica estas cifras.</p>
      <dl>
        <div><dt>Sin ayuda</dt><dd>{report.recovered} de {report.compared}</dd></div>
        <div><dt>Con ayuda</dt><dd>{report.assisted}</dd></div>
        <div><dt>De nuevo bloqueadas</dt><dd>{report.blocked}</dd></div>
      </dl>
      <button onClick={() => downloadReport(reportHtml(report, location.origin, true),
        "mnemo-ejemplo-" + scenario.slug + ".html")}><Download size={16}/> Descargar informe de ejemplo (HTML)</button>
    </section>
    <section className={s.questions}>
      <h2>¿Publicarías también la versión móvil?</h2>
      <p>Compara las entregas, revisa el próximo contrato OpenAPI y prepara el relevo con el copiloto.</p>
      <button className={s.primary} onClick={onAnalysis}>Explorar el análisis del caso <ArrowUpRight size={16}/></button>
    </section>
    <div className={s.cases} role="group" aria-label="Explorar otro caso">
      {scenarios.filter(item => item.slug !== scenario.slug).map(item =>
        <a key={item.slug} href={"#" + item.slug}>Probar {item.sector.toLowerCase()} ↗</a>)}
    </div>
  </>;
}
