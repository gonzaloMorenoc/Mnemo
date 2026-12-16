"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { recommendRegression } from "@/lib/api/endpoints";
import type { RegressionReport } from "@/lib/api/types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const states = { pass: "Aprobada", fail: "Fallida", flaky: "Intermitente", skipped: "Omitida", unknown: "Sin ejecución registrada" };
const card = "space-y-3 rounded-xl border border-zinc-200 p-4 text-sm";
const factors = { file: "Archivo modificado", memory: "Memoria", name: "Nombre", latest: "Último resultado", recurrence: "Fallos repetidos" };

function download(report: RegressionReport) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "mnemo-regresion.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function RegressionPanel({ orgId, project, token, initialStory }: {
  orgId: string; project: string; token: string | null; initialStory: string;
}) {
  const [story, setStory] = useState(initialStory);
  const [changes, setChanges] = useState("");
  const [limit, setLimit] = useState(10);
  const request = useMutation({
    mutationFn: () => recommendRegression(token!, { org_id: orgId, project, story, changes, limit }),
  });
  const report = request.data;
  if (!project) return <p className={card}>Selecciona un proyecto en la cabecera para priorizar sus pruebas.</p>;
  return <section className="max-w-2xl space-y-4" aria-label="Regresión por proyecto">
    <form className={card} onSubmit={(event) => { event.preventDefault(); request.mutate(); }}>
      <h2 className="text-base font-semibold">Qué volver a probar · {project}</h2>
      <p className="text-zinc-600">Escribe una historia, pega los archivos modificados o combina ambos. Mnemo consulta el historial del proyecto sin enviar el código a un modelo de IA.</p>
      <fieldset disabled={request.isPending} className="space-y-4">
        <label className="block space-y-1">
          <span className="font-medium">Historia o cambio funcional</span>
          <Textarea rows={3} value={story} maxLength={10000} placeholder="Limitar los intentos de pago con tarjeta"
            onChange={(e) => { setStory(e.target.value); request.reset(); }} />
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Rutas de archivos o diff de Git</span>
          <Textarea rows={4} className="font-mono text-xs" value={changes} maxLength={60000}
            placeholder="src/checkout/payment.ts" onChange={(e) => { setChanges(e.target.value); request.reset(); }} />
        </label>
        <p className="text-xs text-zinc-500">Una ruta por línea o un diff unificado de hasta 60.000 caracteres. Omite secretos y datos personales.</p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label>Máximo de pruebas
            <select className="ml-2 rounded-lg border p-2" value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); request.reset(); }}>
              {[5, 10, 20, 50].map(n => <option key={n}>{n}</option>)}
            </select>
          </label>
          <Button type="submit" disabled={!token || request.isPending || !(story.trim() || changes.trim())}>
            {request.isPending ? "Analizando…" : "Recomendar pruebas"}
          </Button>
        </div>
      </fieldset>
    </form>
    {request.isError && <p role="alert" className="text-sm text-red-700">No se pudo consultar la regresión. {request.error.message}</p>}
    {report && <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 role="status" className="font-semibold">{report.recommendations.length} de {report.matched} candidatas · {report.observed} pruebas observadas</h3>
        <Button size="sm" variant="outline" onClick={() => download(report)}>Descargar JSON</Button>
      </div>
      {report.partial && <p className="rounded-lg bg-amber-50 p-3 text-sm">Historial parcial. Se alcanzó el límite de fichas, ejecuciones o resultados.</p>}
      {!report.matched && <p className={card}>No se encontraron pruebas relacionadas. Revisa la cobertura y vincula fichas con etiquetas como <code>test:login_otp</code> y <code>path:src/login.ts</code>.</p>}
      <ol className="space-y-3">
        {report.recommendations.map((test, i) => <li className={card} key={test.name}>
          <div className="flex items-start justify-between gap-3">
            <h4 className="break-all font-semibold">{i + 1}. {test.name}</h4>
            <strong className="shrink-0 rounded-lg bg-blue-50 px-2 py-1 text-blue-800">{test.score} pts</strong>
          </div>
          <p>{states[test.status]} · {test.failures} fallos en {test.runs} ejecuciones</p>
          <p className="text-xs text-zinc-600">{(Object.keys(factors) as (keyof typeof factors)[])
            .filter(key => test.weights[key]).map(key => factors[key] + " +" + test.weights[key]).join(" · ")}</p>
          {test.matches.length > 0 && <p>Coincidencias en el nombre · {test.matches.join(", ")}</p>}
          {test.sources.map(s => <p key={s.id} className="break-words border-l-2 border-blue-200 pl-3">
            {s.title} · v{s.revision} · {s.via === "tag" ? "Etiqueta de prueba" : "Familia de defectos"} · {s.matches.join(", ")}
          </p>)}
          {test.last_seen && <p className="break-all text-xs text-zinc-500">Última ejecución · {new Date(test.last_seen).toLocaleString("es")} · {test.last_run_id}</p>}
        </li>)}
      </ol>
      {report.unlinked_count > 0 && <details className={card}>
        <summary className="cursor-pointer">Fichas relacionadas sin prueba vinculada · {report.unlinked_count}</summary>
        {report.unlinked.map(s => <p key={s.id}>{s.title} · v{s.revision}</p>)}
        {report.unlinked_count > report.unlinked.length && <p>Se muestran las primeras diez.</p>}
      </details>}
      <p className="text-xs text-zinc-500">Los puntos ordenan la revisión. No son porcentajes de cobertura. Hasta 500 fichas, 100 ejecuciones y 20.000 resultados. Solo puntúa la ficha de mayor peso.</p>
    </div>}
  </section>;
}
