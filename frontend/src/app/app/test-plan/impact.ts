import type { RegressionReport } from "@/lib/api/types";

export const states = { pass: "Aprobada", fail: "Fallida", flaky: "Intermitente", skipped: "Omitida", unknown: "Sin ejecución registrada" };
export const pathStates = { executed: "Con historial", declared: "Sin ejecutar", unlinked: "Sin vínculo" };
type Candidate = RegressionReport["recommendations"][number];

export function historySummary(test: Candidate) {
  return `${test.failures} ${test.failures === 1 ? "fallo" : "fallos"} en ${test.runs} ${test.runs === 1 ? "ejecución" : "ejecuciones"}`;
}

export function reason(test: Candidate) {
  if (test.files?.length) return "El diagnóstico señala " + test.files.join(", ");
  const source = test.sources[0];
  if (!source) return "Coincidencia en el nombre · " + test.matches.join(", ");
  const rule = { path: "Ruta exacta", topic: "Tema de la ficha", text: "Términos del contenido" }[source.rule];
  return rule + " · " + source.matches.join(", ") + (source.via === "family" ? " · Familia de defectos" : " · Etiqueta de prueba");
}

export function planText(report: RegressionReport, selected: Candidate[]) {
  // Texto plano. No interpolar la historia ni el cuerpo del diff en el documento.
  const lines = [
    "Mnemo · Plan de regresión · " + report.project,
    "Pruebas seleccionadas · " + selected.length + " de " + report.matched,
    "El historial es anterior al análisis. Comprueba los resultados en la nueva versión.",
  ];
  if (report.partial) lines.push("Historial parcial.");
  for (const test of selected) {
    lines.push("", "[ ] " + test.name, "    " + reason(test),
      "    " + states[test.status] + " · " + historySummary(test));
    if (test.last_run_id) lines.push("    Última ejecución · " + test.last_run_id);
    if (test.last_failure_id) lines.push("    Último fallo · " + test.last_failure_id);
    for (const source of test.sources) lines.push("    " + source.title + " · v" + source.revision + " · " + source.id);
  }
  const impact = report.impact;
  if (impact?.total) {
    lines.push("", "Revisión de archivos · " + impact.paths.length + " de " + impact.total);
    for (const file of impact.paths) lines.push(pathStates[file.state] + " · " + file.path);
  }
  if (report.unlinked_count) {
    lines.push("", "Fichas sin prueba · " + report.unlinked.length + " de " + report.unlinked_count);
    for (const item of report.unlinked) lines.push("[ ] " + item.title + " · v" + item.revision);
  }
  return lines.map(line => line.replace(/[\r\n]+/g, " ")).join("\n");
}
