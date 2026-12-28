"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { recommendRegression } from "@/lib/api/endpoints";
import { ImpactPlan } from "./ImpactPlan";
import s from "./impact.module.css";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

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
  if (!project) return <p className={s.notice}>Selecciona un proyecto en la cabecera para priorizar sus pruebas.</p>;
  return <section className={s.panel} aria-label="Regresión por proyecto">
    <form className={s.form} onSubmit={(event) => { event.preventDefault(); request.mutate(); }}>
      <p className={s.caption}>QA Impact Analysis · {project}</p>
      <h2>¿Qué deberíamos volver a probar?</h2>
      <p className="text-zinc-600">Describe el cambio, pega rutas o un diff, o combina ambas entradas. Mnemo contrasta el cambio con las fichas, los defectos y las pruebas del proyecto sin enviar código a un modelo de IA.</p>
      <fieldset disabled={request.isPending} className={s.fields}>
        <label className="block space-y-1">
          <span className="font-medium">Historia o cambio funcional</span>
          <Textarea rows={4} value={story} maxLength={10000} placeholder="Limitar los intentos de pago con tarjeta"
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
    {report && report.project !== project && <p role="alert">La respuesta corresponde a otro proyecto. Vuelve a analizar el cambio.</p>}
    {report && report.project === project && token && <ImpactPlan key={request.submittedAt} report={report} token={token} orgId={orgId} />}
  </section>;
}
