import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Download } from "lucide-react";
import { ReviewSource } from "@/components/knowledge/KnowledgeInsights";
import { Button } from "@/components/ui/button";
import type { RegressionReport } from "@/lib/api/types";
import { pathStates, planText, reason, states } from "./impact";
import s from "./impact.module.css";

const factors = { file: "Archivo modificado", memory: "Memoria", name: "Nombre", latest: "Último resultado", recurrence: "Fallos repetidos" };

function download(content: string, type: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function Run({ id, label }: { id: string; label: string }) {
  return <Link className={s.link} href={`/app/autopilot?run=${encodeURIComponent(id)}`} target="_blank" rel="noreferrer">
    {label} <ArrowUpRight aria-hidden size={14} /><span className="sr-only"> (nueva pestaña)</span>
  </Link>;
}

export function ImpactPlan({ report, token, orgId }: { report: RegressionReport; token: string; orgId: string }) {
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const { impact, recommendations } = report;
  const selected = recommendations.filter(t => !excluded.has(t.name));
  const scope = { token, orgId, readOnly: true };
  return <section className={s.results} aria-label="Plan de regresión">
    <div className={s.row}>
      <h3 role="status">{recommendations.length} de {report.matched} candidatas · {report.observed} pruebas observadas</h3>
      <Button size="sm" variant="outline" onClick={() => download(JSON.stringify(report, null, 2), "application/json", "mnemo-regresion.json")}>Descargar JSON</Button>
    </div>
    {report.partial && <p className={s.notice}>Historial parcial. Se alcanzó el límite de fichas, ejecuciones o resultados.</p>}
    {impact && <>
      <dl className={s.numbers}>
        <div><dt>Vínculo por ruta</dt><dd>{impact.direct}</dd></div>
        <div><dt>Por contexto</dt><dd>{report.matched - impact.direct}</dd></div>
        <div><dt>Último resultado fallido</dt><dd>{impact.failing}</dd></div>
        <div><dt>Sin ejecución efectiva</dt><dd>{impact.unverified}</dd></div>
      </dl>
      <p className={s.hint}>Los recuentos incluyen todas las candidatas antes del límite. El historial orienta la selección y no garantiza que el cambio esté cubierto.</p>
      {impact.total > 0 && <details className={s.paths} open={impact.counts.unlinked + impact.counts.declared > 0}>
        <summary>Archivos modificados · {impact.total} · {impact.counts.unlinked} sin vínculo · {impact.counts.declared} sin ejecutar</summary>
        {impact.paths.map(file => <div key={file.path} className={s.file}>
          <b data-state={file.state}>{pathStates[file.state]}</b>
          <div><code>{file.path}</code>
            <p>{file.linked ? `${file.executed} de ${file.linked} pruebas con historial de ejecución · ${file.tests.join(", ")}`
              : "Revisa este archivo manualmente o vincula una ficha con etiquetas path: y test:."}</p>
          </div>
        </div>)}
        {impact.total > impact.paths.length && <p>Primeros {impact.paths.length} archivos. Se priorizan las rutas sin evidencia.</p>}
      </details>}
    </>}
    {report.unlinked_count > 0 && <details className={s.paths}>
      <summary>Fichas relacionadas sin prueba vinculada · {report.unlinked_count}</summary>
      {report.unlinked.map(source => <ReviewSource key={source.id} source={source} {...scope} />)}
      {report.unlinked_count > report.unlinked.length && <p>Se muestran las primeras diez.</p>}
    </details>}
    {!report.matched && <p className={s.notice}>No se encontraron pruebas relacionadas. Revisa la cobertura y vincula fichas con etiquetas como <code>test:login_otp</code> y <code>path:src/login.ts</code>.</p>}
    {!!recommendations.length && <div className={s.row}>
      <h3 aria-live="polite">Plan de regresión · {selected.length} de {recommendations.length}</h3>
      <button className={s.link} onClick={() => setExcluded(excluded.size ? new Set() : new Set(recommendations.map(t => t.name)))}>
        {excluded.size ? "Seleccionar todas" : "Quitar selección"}
      </button>
      <Button size="sm" disabled={!selected.length} onClick={() => download(planText(report, selected), "text/plain;charset=utf-8", "mnemo-plan.txt")}>
        <Download size={15} /> Descargar plan
      </Button>
    </div>}
    <ol>{recommendations.map((test, i) => <li className={s.test} key={test.name}>
      <input type="checkbox" aria-label={"Incluir " + test.name} checked={!excluded.has(test.name)} onChange={() => {
        const next = new Set(excluded);
        if (!next.delete(test.name)) next.add(test.name);
        setExcluded(next);
      }} />
      <div>
        <div className={s.row}><h4>{i + 1}. {test.name}</h4><b>{test.score} pts</b></div>
        <p>{test.relation && <strong>{test.relation === "direct" ? "Por ruta" : "Por contexto"} · </strong>}{reason(test)}</p>
        <p><strong data-status={test.status}>{states[test.status]}</strong> · {test.failures} fallos en {test.runs} ejecuciones</p>
        <div className={s.row}>
          {test.last_run_id && <Run id={test.last_run_id} label={"Última ejecución" + (test.last_seen ? " · " + new Date(test.last_seen).toLocaleDateString("es-ES") : "")} />}
          {test.last_failure_id && test.last_failure_id !== test.last_run_id && <Run id={test.last_failure_id} label="Último fallo" />}
        </div>
        <details>
          <summary>Ver fundamentos y fuentes</summary>
          <p className={s.hint}>{(Object.keys(factors) as (keyof typeof factors)[])
            .filter(key => test.weights[key]).map(key => factors[key] + " +" + test.weights[key]).join(" · ")}</p>
          {test.matches.length > 0 && <p>Coincidencias en el nombre · {test.matches.join(", ")}</p>}
          {test.sources.map(source => <div key={source.id} className={s.source}>
            <p>{source.kind === "riesgo" && "Riesgo · "}{source.via === "family" ? "Familia de defectos" : "Etiqueta de prueba"} · {source.matches.join(", ")}</p>
            <ReviewSource source={source} {...scope} />
          </div>)}
        </details>
      </div>
    </li>)}</ol>
    <p className={s.hint}>Los puntos ordenan la revisión. Solo puntúa la ficha de mayor peso. Hasta 500 fichas, 100 ejecuciones y 20.000 resultados. El JSON contiene el análisis completo devuelto, el plan incluye las pruebas seleccionadas.</p>
  </section>;
}
