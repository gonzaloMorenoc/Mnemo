import type { ExecutiveReport } from "@/lib/api/brain";

const escapeHtml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

export function reportHtml(r: ExecutiveReport, origin: string, simulated = false) {
  const panel = new URL("/app/brain", origin);
  if (!["https:", "http:"].includes(panel.protocol)) throw new Error("Origen no válido");
  panel.searchParams.set("informe", r.project_id);
  panel.hash = "relevo";
  const values = [r.total, r.compared, r.recovered, r.assisted, r.blocked, r.pending,
    r.ready, r.changed, r.unresolved, r.open_blockers, r.outdated];
  if (r.compared) values.push(r.before_minutes!, r.after_minutes!, r.before_help!, r.after_help!);
  if (values.some(n => !Number.isSafeInteger(n) || n < 0) ||
      r.total !== r.compared + r.pending + r.ready + r.changed + r.unresolved ||
      r.compared !== r.recovered + r.assisted + r.blocked || r.outdated > r.compared) {
    throw new Error("Recuentos incoherentes");
  }
  const date = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" })
    .format(new Date(r.generated_at));
  const recovered = r.compared ? Math.round(100 * r.recovered / r.compared) + " %" : "Sin datos";
  const action = r.open_blockers ? "Documentar los bloqueos abiertos y vincular cada solución a una ficha vigente."
    : r.ready || r.changed ? "Pedir a otro QA que repita las tareas documentadas con la revisión vigente."
    : r.pending ? "Completar y revisar las repeticiones en curso."
    : r.outdated ? "Revisar las soluciones que han cambiado desde la validación."
    : r.assisted || r.blocked ? "Revisar las tareas que todavía requirieron ayuda o quedaron bloqueadas."
    : r.total ? "Conservar los procedimientos contrastados para el próximo relevo."
    : "Validar un ensayo de relevo para identificar posibles bloqueos.";
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mnemo · Informe de relevo</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:36px 5%;max-width:900px;color:#162341;font:15px/1.5 system-ui,sans-serif}
header,footer{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:1px solid #c6d3ec;padding-bottom:12px}
header b{font-size:23px;letter-spacing:-1px}small,footer,header{font-size:13px;color:#405373}
h1,h2,strong{font:normal 44px/1.1 Georgia,serif;letter-spacing:-.03em}h1{margin:26px 0 6px}
h2{font-size:25px;margin:22px 0 10px}p{margin:6px 0 14px;overflow-wrap:anywhere}
section{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:20px;background:#edf2ff;border-top:3px solid #2146c6}
strong{display:block;color:#193eae;margin:4px 0}article,section,table,footer{break-inside:avoid}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;border-bottom:1px solid #d5deed;padding:7px 0}
th:first-child{text-align:left}tbody th{font-weight:400}a{color:#193eae}footer{margin-top:22px;border-top:1px solid #c6d3ec;border-bottom:0;padding:14px 0}
@media(max-width:540px){section{grid-template-columns:1fr}h1{font-size:34px}body{font-size:14px}th,td{padding:7px 3px}}
@page{size:A4;margin:16mm}@media print{body{padding:0;font-size:10pt}section{print-color-adjust:exact}h1,strong{font-size:28pt}h2{font-size:17pt}}
</style></head><body>
<header><b>Mnemo</b><span>${date} UTC</span></header>
<main><h1>Informe de relevo de QA</h1>
${simulated ? "<b>Simulación · Datos ficticios del equipo. No evalúa a la persona que visita la demo.</b>" : ""}
<p>Proyecto <b>${escapeHtml(r.project)}</b> · Historial disponible hasta la fecha de emisión</p>
<section><div>Resolución sin ayuda<strong>${recovered}</strong>${r.compared ? `${r.recovered} de ${r.compared} tareas comparables` : "Sin repeticiones comparables"}</div>
<div>Cobertura del seguimiento<strong>${r.compared} de ${r.total}</strong>Bloqueos originales con repetición comparable</div></section>
<article><h2>Qué cambió al repetir la tarea</h2>
${r.compared ? `<p>Sin ayuda <b>${r.recovered}</b> · Con ayuda <b>${r.assisted}</b> · De nuevo bloqueadas <b>${r.blocked}</b></p>
<table><thead><tr><th scope="col">Totales de las mismas tareas</th><th scope="col">Antes</th><th scope="col">Después</th></tr></thead>
<tbody><tr><th scope="row">Minutos declarados</th><td>${r.before_minutes}</td><td>${r.after_minutes}</td></tr>
<tr><th scope="row">Intervenciones</th><td>${r.before_help}</td><td>${r.after_help}</td></tr></tbody></table>
<small>Se compara la primera repetición validada con solución vigente de cada tarea. Los tiempos incluyen intentos bloqueados y no demuestran ahorro.</small>`
: "<p>Para comparar resultados hace falta que otro QA repita una tarea bloqueada y una tercera persona valide el ensayo.</p>"}
${r.outdated ? `<p>Comparaciones cuya solución cambió o dejó de estar disponible tras validar <b>${r.outdated}</b>.</p>` : ""}</article>
<article><h2>Seguimiento pendiente</h2>
<p>Sin solución vigente <b>${r.unresolved}</b> · Por repetir <b>${r.ready}</b> · En curso <b>${r.pending}</b> · No comparables por cambio de fuente <b>${r.changed}</b></p>
<p><b>Bloqueos abiertos en el proyecto · ${r.open_blockers}</b><br>Incluye los reabiertos y los surgidos al repetir. Este recuento puede coincidir con tareas ya contabilizadas.</p>
<h2>Próximo paso</h2><p>${action}</p></article></main>
<footer><span>Resumen informativo sin firma. No sustituye al acta de traspaso.</span>
${simulated ? "<span>Mnemo · Demo pública</span>" : `<a href="${escapeHtml(panel.href)}" rel="noreferrer">Consultar evidencias en Mnemo (requiere acceso)</a>`}</footer>
</body></html>`;
}

export function downloadReport(html: string, filename: string) {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
