import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api/client";
import { askKnowledge } from "@/lib/api/endpoints";
import { CitedSources } from "@/components/knowledge/CitedSources";
import { ReviewSource } from "@/components/knowledge/KnowledgeInsights";
import dynamic from "next/dynamic";

import { count, dependency, type Card, type Analysis } from "./analysis";
import s from "./brain.module.css";
import h from "./health.module.css";

const Contracts = dynamic(() => import("./Contracts").then(m => m.Contracts));
const sections = {
  "#entrega": "Entrega", "#cronologia": "Cronología", "#equipo": "Dependencia del equipo",
  "#openapi": "Contratos OpenAPI", "#copiloto": "Copiloto QA",
};
export type Section = keyof typeof sections;
export function isSection(hash: string): hash is Section { return Object.hasOwn(sections, hash); }
type Props = {
  section: Section; navigate: (section: Section | "#relevo" | "#impacto") => void;
  orgId: string; project: string; userId: string; token: string; readOnly: boolean;
};
type Content = { data: Analysis; render: (card: Card) => React.ReactNode };
const states: Record<string, string> = {
  pass: "Superada", fail: "Fallida", flaky: "Intermitente", skipped: "Omitida", regression: "Regresión",
  missing: "Ausente", recovered: "Recuperada",
};
const fields: Record<string, string> = {
  title: "título", challenge: "reto", approach: "procedimiento", outcome: "resultado", domain: "dominio",
  kind: "tipo", tags: "etiquetas", status: "estado", defect_family_id: "familia", source: "fuente",
  source_url: "enlace", confidence: "confianza", run_id: "ejecución",
};
const date = (value: string) => new Date(value).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });
const runLink = (id: string) => "/app/autopilot?run=" + encodeURIComponent(id);

function Timeline({ data, render }: Content) {
  const [search, setSearch] = useState("");
  const cards = new Map(data.cards.map(card => [card.id, card]));
  const events = data.events.filter(e => {
    const card = cards.get(e.id);
    return card && [card.title, card.domain, ...e.fields.map(k => fields[k])].join(" ")
      .toLowerCase().includes(search.trim().toLowerCase());
  });
  return <section className="space-y-4">
    <p>Historial de fichas activas con su título actual. Abre un cambio para revisar la versión vigente y sus pruebas.</p>
    <label className="block">Filtrar por título, dominio o campo
      <input type="search" className={s.input} value={search} onChange={e => setSearch(e.target.value)} />
    </label>
    <p role="status">{count(events.length, "revisión", "revisiones")}{data.truncated && " · Solo se incluyen las últimas 200"}</p>
    <ol className="ml-1 border-l border-slate-300">{events.map(event => <li className="relative pb-6 pl-5" key={event.id + "/" + event.revision}>
      <span className="absolute -left-1 top-1.5 size-2 rounded-full bg-blue-700" />
      <time className={s.caption} dateTime={event.at}>{date(event.at)} · v{event.revision}</time>
      <details>
        <summary className="py-2"><strong>{cards.get(event.id)?.title}</strong> · {event.revision === 1 ? "Registro inicial" :
          event.fields.map(field => fields[field] ?? field).join(", ") || "Revisión sin comparación"}</summary>
        {render(cards.get(event.id)!)}
      </details>
    </li>)}</ol>
  </section>;
}

function Team({ data, render }: Content) {
  const [critical, setCritical] = useState(false);
  const domains = new Map<string, Card[]>();
  for (const card of data.cards) {
    if (critical && !card.critical) continue;
    const name = card.domain?.trim() || "Sin dominio";
    if (!domains.has(name)) domains.set(name, []);
    domains.get(name)!.push(card);
  }
  return <section className="space-y-4">
    <p>¿En qué tareas dependemos de una sola persona? Contamos la última evaluación validada por participante activo y versión. Dos personas autónomas dan respaldo a esa ficha.</p>
    <label><input type="checkbox" checked={critical} onChange={e => setCritical(e.target.checked)} /> Solo fichas críticas</label>
    {!domains.size && <p>Sin fichas para este filtro.</p>}
    {[...domains].map(([domain, cards]) => {
      const single = cards.filter(c => c.independent === 1).length;
      const unknown = cards.filter(c => !c.assessed).length;
      const none = cards.filter(c => c.assessed && !c.independent).length;
      const minimum = unknown ? "Sin calcular" : String(Math.min(...cards.map(c => c.independent ?? 0)));
      return <details key={domain} className="border-t py-4">
        <summary><b>{domain}</b> · {count(cards.length, "ficha")} · Mínimo de personas autónomas por ficha · {minimum}
          <span className="mt-1 block text-slate-600">{single} con una persona · {none} sin autonomía · {unknown} sin evaluar · {cards.length - single - unknown - none} con respaldo</span>
        </summary>
        {cards.map(card => <div key={card.id} className="mt-5">
          <p className={s.caption}>{dependency(card)} {card.assessed ? " · " + card.independent + " de " + card.assessed + " con autonomía" : ""}</p>
          {render(card)}
        </div>)}
      </details>;
    })}
    <Link href="/app/onboarding" className={s.link}>Preparar a otra persona en onboarding →</Link>
  </section>;
}

const verdicts = { stop: "Detener y revisar fallos", review: "Revisar antes de publicar", unknown: "Sin resultados", clear: "Sin alertas en la muestra" };
function Release({ data, render }: Content) {
  const report = data.release;
  if (!report) return <p>Sin ejecuciones. <Link className={s.link} href="/app/integrations">Conectar el CI</Link></p>;
  return <section className="space-y-5">
    <div className={h.action} data-verdict={report.verdict}><h3 className={s.heading}>{verdicts[report.verdict]}</h3>
      <p>Última ejecución frente a la anterior, por nombre exacto de prueba. Confirma que ambas cubren la misma suite. La decisión de publicar corresponde al equipo.</p>
      {report.stale && <p>La ejecución tiene al menos 90 días.</p>}
      {report.runs.length < 2 && <p>Falta una ejecución anterior para comparar.</p>}
    </div>
    <div className="flex flex-wrap gap-4">{report.runs.map((run, i) => <Link key={run.id} className={s.link} href={runLink(run.id)}>
      {i ? "Anterior" : "Candidata"} · {date(run.at)} ↗</Link>)}</div>
    {report.runs.length > 1 && !report.baseline && <p>La ejecución anterior no tiene resultados en la muestra.</p>}
    <p>{count(report.totals.pass ?? 0, "superada")} · {count(report.totals.fail ?? 0, "fallida")} · {count(report.totals.flaky ?? 0, "intermitente")} · {count(report.totals.skipped ?? 0, "omitida")}</p>
    <h3 className={s.heading}>Señales de regresión</h3>
    <p>{count(report.counts.regression ?? 0, "regresión", "regresiones")} · {count(report.counts.missing ?? 0, "ausente")} · {count(report.counts.recovered ?? 0, "recuperada")}</p>
    <ul>{report.changes.map(c => <li key={c.name} className="border-t py-2"><b>{states[c.kind]}</b> · <code>{c.name}</code>
      <span className="block text-slate-600">{c.before ? states[c.before] : "Sin registro"} → {c.status ? states[c.status] : "Sin registro"}</span>
    </li>)}</ul>
    {report.total > report.changes.length && <p>Primeras 100 de {report.total} señales y pruebas pendientes.</p>}
    <h3 className={s.heading}>Fichas críticas sin verificar · {report.gaps.length}</h3>
    <p>Exigimos pruebas vinculadas, superadas en la candidata después de la última revisión. Cada ficha muestra el último resultado conocido, que puede pertenecer a otra ejecución.</p>
    {data.cards.filter(c => report.gaps.includes(c.id)).map(render)}
  </section>;
}

function Copilot({ data, token, orgId, project, render }: Content & Pick<Props, "token" | "orgId" | "project">) {
  const [question, setQuestion] = useState("");
  const [id, setId] = useState("");
  const card = data.cards.find(c => c.id === id);
  const report = data.release;
  const context = card ? [card.domain, card.title, "v" + card.revision, ...card.tests.slice(0, 4).map(t =>
    t.name + " (" + (t.status ?? "sin resultado") + ")")].filter(Boolean).join(" · ") :
    report ? [verdicts[report.verdict], ...report.changes.slice(0, 5).map(c => states[c.kind] + " " + c.name)].join(" · ") : "";
  const ask = useMutation({
    mutationFn: (text: string) => askKnowledge(token, { org_id: orgId, project, question: text }),
  });
  return <form className="space-y-4" onSubmit={e => {
    e.preventDefault();
    if (question.trim() && !ask.isPending) ask.mutate([question.trim(), context.slice(0, 800)].filter(Boolean).join("\n"));
  }}>
    <label className="block">Contexto de la consulta
      <select className={s.input} value={id} disabled={ask.isPending} onChange={e => { setId(e.target.value); ask.reset(); }}>
        <option value="">Última entrega</option>
        {data.cards.map(c => <option key={c.id} value={c.id}>{c.domain} · {c.title}</option>)}
      </select>
    </label>
    <div className={h.action}><p className={s.caption}>Contexto que se enviará con la pregunta</p>
      <p>{context.slice(0, 800) || "Sin evidencia adicional"}</p></div>
    {card && render(card)}
    <label className="block">¿Qué necesitas comprobar?
      <textarea className={s.input} rows={3} disabled={ask.isPending} maxLength={1100} value={question}
        placeholder="¿Qué casos límite debería repetir y por qué?" onChange={e => { setQuestion(e.target.value); ask.reset(); }} />
    </label>
    <p>Consulta con IA sobre este proyecto y la memoria compartida de la organización. Evita incluir secretos o datos personales.</p>
    <button className={s.primary} disabled={!question.trim() || ask.isPending}>{ask.isPending ? "Consultando…" : "Preguntar al copiloto"}</button>
    {ask.isError && <p role="alert">No se pudo consultar la memoria. Revisa las fuentes y vuelve a intentarlo.</p>}
    {ask.data && <div role="status" className="space-y-4">
      {ask.data.citations.length ? <><p className="whitespace-pre-wrap">{ask.data.answer}</p>
        <CitedSources citations={ask.data.citations} sources={ask.data.sources} /></> :
        <p>Sin fuentes verificables para esta pregunta. Prueba con otra ficha o documenta el caso.</p>}
    </div>}
  </form>;
}

export function AnalysisPanel({ section, navigate, orgId, userId, project, token, readOnly }: Props) {
  const query = useQuery({
    queryKey: ["brain", orgId, project, userId, "analysis", readOnly], gcTime: 0, retry: false,
    queryFn: ({ signal }) => apiRequest<Analysis>("/api/v2/brain/analysis?" + new URLSearchParams({ org_id: orgId, project }), "GET", { token, signal }),
  });
  const data = query.data;
  if (query.isError) return <p role="alert">No se pudo cargar el análisis. <button className={s.link} onClick={() => query.refetch()}>Reintentar</button></p>;
  if (!data) return <p role="status">Reuniendo evidencia…</p>;
  const render = (card: Card) => <div className="my-3 space-y-2 border-l-2 border-slate-200 pl-4" key={card.id}>
    <ReviewSource source={card} orgId={orgId} token={token} readOnly={readOnly} />
    {!card.tests.length && <p>Sin pruebas vinculadas.</p>}
    {card.tests.map(test => <p key={test.name}><code>{test.name}</code> · {test.status ? states[test.status] : "Sin resultado"}
      {test.run && <> · <Link className={s.link} href={runLink(test.run)}>Ver ejecución ↗</Link></>}</p>)}
    {card.more > 0 && <p>Quedan fuera de la muestra · {count(card.more, "prueba")}.</p>}
  </div>;
  return <section>
    <div className={h.header}><div><p className={s.caption}>Análisis del proyecto</p>
      <h2 className={h.title}>{sections[section]}</h2></div>
      <button className={s.link} onClick={() => navigate(section === "#equipo" ? "#relevo" : "#impacto")}>
        {section === "#equipo" ? "Ensayar relevo" : "Priorizar regresión"} →</button>
    </div>
    <div className={h.layout}>
      <nav className={h.filters} aria-label="Análisis del proyecto">{(Object.keys(sections) as Section[]).map(key =>
        (key !== "#equipo" || data.team) && <button key={key} aria-pressed={section === key} onClick={() => navigate(key)}>{sections[key]}</button>)}</nav>
      <div className="min-w-0 space-y-4 pt-3 text-sm leading-relaxed">
        {data.partial && <p className={s.notice}>Muestra limitada a 500 fichas, 100 ejecuciones y 20 000 resultados. Puede faltar evidencia.</p>}
        {section === "#entrega" && <Release data={data} render={render} />}
        {section === "#cronologia" && <Timeline data={data} render={render} />}
        {section === "#equipo" && (data.team ? <Team data={data} render={render} /> : <p>Reservado a responsables de la organización.</p>)}
        {section === "#openapi" && <Contracts cards={data.cards} render={render} />}
        {section === "#copiloto" && <Copilot data={data} token={token} project={project} orgId={orgId} render={render} />}
      </div>
    </div>
  </section>;
}
