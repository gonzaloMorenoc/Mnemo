"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/providers/auth-provider";
import { getKnowledgeInsights, getKnowledgeItem } from "@/lib/api/endpoints";
import type { KnowledgeReference } from "@/lib/api/types";
import { ItemCard, KnowledgeBody } from "./KnowledgeBrowser";

const labels: Record<string, string> = {
  title: "título", challenge: "reto", approach: "enfoque", outcome: "resultado",
  kind: "tipo", tags: "etiquetas", domain: "dominio", status: "estado", defect_family_id: "familia",
};
const rules = { quantity: "Cantidades distintas", negation: "Afirmación y negación", polarity: "Términos opuestos" };
const states = {
  pass: "Aprobada", fail: "Fallida", flaky: "Intermitente", skipped: "Omitida",
  before: "Anterior al cambio", unknown: "Sin resultado",
};
const card = "space-y-3 rounded-xl border border-zinc-200 bg-white p-4 text-sm break-words";
const action = "text-sm font-medium text-blue-700 underline underline-offset-2";

export function ReviewSource({ source, orgId, token, readOnly = false, label }: {
  source: KnowledgeReference; orgId: string; token: string; readOnly?: boolean; label?: string;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["review-item", orgId, source.id, source.revision, user?.id],
    queryFn: () => getKnowledgeItem(token, { org_id: orgId, id: source.id }),
    enabled: open,
  });
  const refresh = () => {
    setOpen(false);
    for (const key of ["knowledge-insights", "knowledge-browse", "review-item", "brain", "practice"]) {
      void qc.invalidateQueries({ queryKey: [key, orgId] });
    }
  };
  return (
    <div className="space-y-1">
      <button className={action + " text-left"} aria-expanded={open}
        aria-label={label ? `${label} · v${source.revision} · ${source.title}` : undefined} onClick={() => setOpen(!open)}>
        {label ?? source.title} · v{source.revision}
      </button>
      <p className="text-xs text-zinc-500">{source.project || "Toda la organización"} · {source.source} · {source.domain || "Sin dominio"}</p>
      {open && (query.isError ? <p role="alert">No se pudo abrir la ficha.</p> :
        !query.data ? <p>Cargando ficha…</p> :
        query.data.revision !== source.revision || query.data.project !== source.project ?
          <button className={action} onClick={refresh}>La ficha cambió. Actualizar análisis</button> :
          readOnly ? <KnowledgeBody item={query.data} /> :
          <ItemCard showDetails item={query.data} orgId={orgId} token={token} onDone={refresh} />)}
    </div>
  );
}

export function KnowledgeInsights({ orgId, project }: { orgId: string; project: string }) {
  const { accessToken } = useAuth();
  const [days, setDays] = useState(90);
  const [view, setView] = useState<"conflicts" | "stale" | "impacts">("conflicts");
  const query = useQuery({
    queryKey: ["knowledge-insights", orgId, project, days],
    queryFn: () => getKnowledgeInsights(accessToken!, orgId, project, days),
    enabled: Boolean(accessToken && orgId && project),
    refetchOnMount: "always",
  });
  if (!project) return <p className={card}>Selecciona un proyecto en la cabecera para revisar su memoria y las fichas compartidas.</p>;
  if (query.isError) return <div className={card} role="alert">No se pudo analizar el proyecto.{" "}
    <button className={action} onClick={() => query.refetch()}>Reintentar</button></div>;
  const data = query.data;
  if (!data || !accessToken) return <p role="status">Analizando la memoria…</p>;
  const scope = { orgId, token: accessToken };
  const views = { conflicts: "Discrepancias", stale: "Antigüedad", impacts: "Impacto" } as const;
  return (
    <section className="space-y-4" aria-label="Revisión de la memoria">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{project} · {data.analyzed} fichas analizadas</h2>
        <button className={action} disabled={query.isFetching} onClick={() => query.refetch()}>
          {query.isFetching ? "Actualizando…" : "Actualizar"}
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(Object.keys(views) as (keyof typeof views)[]).map((key) => (
          <button key={key} aria-pressed={key === view} onClick={() => setView(key)}
            className="rounded-xl border border-zinc-200 p-2 text-xs aria-pressed:border-blue-500 aria-pressed:bg-blue-50 sm:text-sm">
            <strong className="block text-xl">{data[key].length}</strong>{views[key]}
          </button>
        ))}
      </div>
      {data.partial && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm">Análisis parcial. Se alcanzó el límite de fichas, comparaciones, ejecuciones, resultados o avisos.</p>}
      {view === "conflicts" && <>
        <p className="text-sm text-zinc-600">Compara las frases de cada pareja antes de corregirlas. Una condición distinta puede explicar la diferencia.</p>
        {data.conflicts.map((c) => <article key={c.left.id + c.right.id} className={card}>
          <h3 className="font-semibold text-amber-800">{rules[c.rule]}</h3>
          {([c.left, c.right]).map((source, i) => <div key={source.id} className="space-y-2 border-l-2 border-zinc-200 pl-3">
            <blockquote>«{i ? c.right_quote : c.left_quote}»</blockquote>
            <ReviewSource source={source} {...scope} />
          </div>)}
        </article>)}
      </>}
      {view === "stale" && <>
        <label className="flex flex-wrap items-center gap-2 text-sm">Sin editar desde hace al menos
          <select className="rounded-lg border p-2" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[30, 90, 180, 365].map((n) => <option key={n} value={n}>{n} días</option>)}
          </select>
        </label>
        <p className="text-sm text-zinc-600">Verifica si la información sigue vigente. La antigüedad por sí sola no cambia el estado.</p>
        {data.stale.map((s) => <article key={s.id} className={card}>
          <strong>{s.age_days} días sin cambios</strong>
          <ReviewSource source={s} {...scope} />
        </article>)}
      </>}
      {view === "impacts" && <>
        <p className="text-sm text-zinc-600">Último cambio por ficha. Vincula una prueba con la etiqueta <code>test:nombre exacto</code>. Las coincidencias sugieren qué repetir y requieren revisión.</p>
        {data.impacts.map((s) => <article className={card} key={s.id}>
          <ReviewSource source={s} {...scope} />
          <p>v{s.revision - 1} → v{s.revision} · {new Date(s.changed_at).toLocaleDateString("es")} · {s.fields.map((f) => labels[f] || f).join(", ")}</p>
          <h3 className="font-semibold">Riesgos relacionados · {s.risk_count}</h3>
          {s.risks.map((risk) => <div key={risk.id}>
            <span className="text-xs">{risk.via === "domain" ? "Mismo dominio" : "Misma familia de defectos"}</span>
            <ReviewSource source={risk} {...scope} />
          </div>)}
          <h3 className="font-semibold">{s.test_count ? `${s.passing} de ${s.test_count} pruebas vinculadas aprobadas tras el cambio` : "Cobertura desconocida · sin pruebas vinculadas"}</h3>
          {s.tests.map((test) => <div key={test.name} className="border-t pt-2">
            <p className="break-all">{test.name} · <strong>{states[test.state]}</strong></p>
            <p className="text-xs text-zinc-500">{test.via === "tag" ? "Etiqueta" : "Familia de defectos"}
              {test.ran_at && <> · {new Date(test.ran_at).toLocaleString("es")} · Ejecución {test.run_id}</>}</p>
          </div>)}
          {(s.risk_count > s.risks.length || s.test_count > s.tests.length) && <p>Se muestran hasta 10 riesgos y 15 pruebas por ficha.</p>}
        </article>)}
      </>}
      {!data[view].length && <p className={card}>No se encontraron avisos de este tipo en los datos analizados.</p>}
      <p className="text-xs text-zinc-500">Hasta 500 fichas, 100 ejecuciones recientes y 20.000 resultados. Se muestran hasta 50 avisos por categoría. Las fechas de ejecución corresponden al registro en Mnemo.</p>
    </section>
  );
}
