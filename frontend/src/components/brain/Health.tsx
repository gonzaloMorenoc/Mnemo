import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { ReviewSource } from "@/components/knowledge/KnowledgeInsights";
import type { HealthKind, HealthReport } from "@/lib/api/brain";
import s from "./brain.module.css";
import h from "./health.module.css";

const categories = {
  conflict: "Contradicciones posibles", coverage: "Áreas críticas", evidence: "Evidencia de pruebas",
  ownership: "Autoría concentrada", age: "Vigencia",
};
const priorities = { 1: "Alta", 2: "Media", 3: "Baja" };

type Props = {
  report: HealthReport; active: number; orgId: string; token: string; readOnly: boolean; onDrill: () => void;
};

export function Health({ report, active, orgId, token, readOnly, onDrill }: Props) {
  const [filter, setFilter] = useState<HealthKind | "all">("all");
  const [urgent, setUrgent] = useState(false);
  const items = report.items.filter(f => (filter === "all" || f.kind === filter) && (!urgent || f.priority === 1));
  const kinds = Object.keys(categories) as HealthKind[];
  const total = filter === "all" ? report.total : report.counts[filter] ?? 0;
  const shown = report.items.filter(f => filter === "all" || f.kind === filter).length;
  return <section aria-labelledby="health-title">
    <div className={h.header}>
      <div>
        <p className={s.caption}>Knowledge Health · {active} {active === 1 ? "ficha activa" : "fichas activas"}</p>
        <h2 className={h.title} id="health-title">Salud del conocimiento</h2>
      </div>
      <p className={h.urgent}><strong>{active ? report.urgent : "—"}</strong> Prioridad alta</p>
    </div>
    {!active ? <div className="space-y-3 py-6">
      <p>Aún no hay fichas activas de este proyecto que se puedan evaluar.</p>
      {!readOnly && <Link className={s.link} href="/app/knowledge?tab=capturar">Documentar el proyecto <ArrowUpRight size={15} /></Link>}
    </div> : <div className={h.layout}>
      <aside>
        <div className={h.filters} role="group" aria-label="Filtrar hallazgos">
          {(["all", ...kinds] as const).map(kind => {
            const count = kind === "all" ? report.total : report.counts[kind] ?? 0;
            return <button key={kind} aria-pressed={filter === kind} onClick={() => { setFilter(kind); setUrgent(false); }}>
              {kind === "all" ? "Todos los hallazgos" : categories[kind]}<b>{count}</b>
              {kind !== "all" && <span aria-hidden style={{ width: (100 * count / Math.max(1, report.total)) + "%" }} />}
            </button>;
          })}
        </div>
        <details className={h.method}>
          <summary>Cómo se calcula</summary>
          <p>Una ficha puede generar varios avisos. Se priorizan las contradicciones posibles, las áreas críticas sin procedimiento y los fallos recientes.</p>
          <p>Revisamos fichas sin actualizar en {report.days} días y buscamos pruebas superadas tras la revisión, en los últimos {report.days} días y hasta 100 ejecuciones.</p>
          <p>Fichas marcadas como críticas · {report.critical}. Se reconocen las etiquetas critico, crítico, flujo-critico, flujo-crítico y critical.</p>
          <p>La autoría indica quién ha documentado un dominio. Para saber quién puede operarlo, haz un ensayo de relevo.</p>
        </details>
      </aside>
      <div>
        <div className={h.listHeader}>
          <p aria-live="polite">{items.length} {items.length === 1 ? "hallazgo" : "hallazgos"} · Por prioridad</p>
          <label><input type="checkbox" checked={urgent} onChange={e => setUrgent(e.target.checked)} /> Solo prioridad alta</label>
        </div>
        {shown < total && <p className={s.notice}>El detalle incluye los primeros 40 avisos por categoría. Hay {total - shown} más fuera de la lista.</p>}
        {!items.length && <p className="py-5">{filter === "coverage" && !report.critical
          ? "Sin fichas marcadas como críticas. Añade la etiqueta critico a un flujo o riesgo para comprobar su documentación."
          : !urgent && filter === "all" ? "Sin hallazgos en las fichas y ejecuciones analizadas."
          : "Sin hallazgos para este filtro."}</p>}
        {items.map(f => <details className={h.entry} key={f.kind + f.refs.map(r => r.id + "/" + r.revision).join("-")}>
          <summary>
            <span className={h.priority} data-level={f.priority}>{priorities[f.priority]}</span>
            <span>
              <small>{categories[f.kind]}{f.refs[0].domain && " · " + f.refs[0].domain}</small>
              <strong>{f.kind === "ownership" ? f.refs[0].domain : f.refs[0].title}</strong>
              {f.reason}
            </span>
            <ChevronDown size={17} aria-hidden />
          </summary>
          <div className={h.body}>
            {f.test && <p>Pruebas sin verificación reciente · {f.missing} de {f.linked}<br />
              <code>{f.test}</code>{f.ran_at && " · " + new Date(f.ran_at).toLocaleDateString("es-ES")}
              {f.run_id && <> · <Link className={s.link} href={`/app/autopilot?run=${encodeURIComponent(f.run_id)}`}>Ver ejecución <ArrowUpRight size={14} /></Link></>}
            </p>}
            {f.refs.map((ref, i) => <div key={ref.id}>
              {f.quotes && <blockquote>«{f.quotes[i]}»</blockquote>}
              <ReviewSource source={ref} orgId={orgId} token={token} readOnly={readOnly} />
            </div>)}
            {f.affected > f.refs.length && <p>Se muestran {f.refs.length} de {f.affected} fichas.</p>}
            <div className={h.action}>
              <p className={s.caption}>Próximo paso</p>
              <p>{f.action}</p>
              {f.kind === "coverage" && !readOnly && <Link className={s.link} href="/app/knowledge?tab=capturar">Crear procedimiento <ArrowUpRight size={14} /></Link>}
              {f.kind === "ownership" && <button className={s.link} onClick={onDrill}>Abrir relevo</button>}
            </div>
          </div>
        </details>)}
      </div>
    </div>}
  </section>;
}
