import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronRight, CircleDashed,
  CircleX, FileClock, GitCompare, Link2Off, ListFilter, Unplug } from "lucide-react";
import { ReviewSource } from "@/components/knowledge/KnowledgeInsights";
import type { Brain } from "@/lib/api/brain";
import { Continuity } from "./Continuity";
import styles from "./brain.module.css";

const results = {
  pass: ["Superadas", "#107565"], fail: ["Fallidas", "#c43a28"],
  flaky: ["Intermitentes", "#ba690e"], skipped: ["Omitidas", "#8791a1"],
};
const categories = {
  failure: ["Pruebas", CircleX], before: ["Pruebas", FileClock], missing: ["Pruebas", CircleDashed],
  pending: ["Pruebas", CircleDashed], ci: ["Pruebas", Unplug], link: ["Pruebas", Link2Off],
  conflict: ["Memoria", GitCompare], guide: ["Memoria", BookOpen], support: ["Memoria", BookOpen],
  age: ["Memoria", FileClock],
} as const;
function category(kind: string) {
  return categories[kind as keyof typeof categories] ?? categories.guide;
}

function Signals({ data }: { data: Brain }) {
  const count = Object.values(data.tests).reduce((a, b) => a + b, 0);
  const keys = Object.keys(results) as (keyof typeof results)[];
  return <section className={styles.signals}>
    <h2 className={styles.heading}>Pruebas <span className={styles.count}>{count}</span></h2>
    {!count ? <p className={styles.hint}>Aún no hay resultados para este proyecto.</p> : <>
      <div className={styles.tape} aria-hidden>
        {keys.map(key => <span key={key} style={{ width: ((data.tests[key] ?? 0) * 100 / count) + "%", background: results[key][1] }} />)}
      </div>
      <dl className={styles.legend}>
        {keys.map(key => <div key={key}>
          <dt><span style={{ backgroundColor: results[key][1] }} />{results[key][0]}</dt>
          <dd>{data.tests[key] ?? 0}</dd>
        </div>)}
      </dl>
      <p className={styles.hint}>Último resultado por nombre en las 100 ejecuciones más recientes.</p>
      {data.recent.map(r => <Link key={r.name} href={`/app/autopilot?run=${encodeURIComponent(r.run_id)}`} className={styles.run}>
        <span style={{ color: results[r.status][1] }} title={r.status === "fail" ? "Fallo" : "Intermitente"}>
          <span className="sr-only">{r.status === "fail" ? "Fallo" : "Intermitente"}</span>
          {r.status === "fail" ? <CircleX size={15} /> : <CircleDashed size={15} />}
        </span>
        <span className="min-w-0">{r.name}</span>
        <time dateTime={r.ran_at} title={new Date(r.ran_at).toLocaleString("es-ES")}>
          {new Date(r.ran_at).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}
        </time>
        <ArrowUpRight size={14} />
      </Link>)}
    </>}
  </section>;
}

type Context = { data: Brain; orgId: string; token: string };

function Gap({ gap, context }: { gap: Brain["gaps"][number]; context: Context }) {
  const [, Icon] = category(gap.kind);
  const { data, orgId, token } = context;
  const [open, setOpen] = useState(false);
  const refs = gap.refs;
  const examples = gap.examples ?? [];
  const href = gap.run_id ? `/app/autopilot?run=${encodeURIComponent(gap.run_id)}`
    : gap.kind === "ci" ? "/app/integrations" : gap.kind === "conflict" || gap.kind === "age"
      ? "/app/knowledge?tab=revision" : gap.kind === "guide" || gap.kind === "support"
        ? "/app/knowledge?tab=capturar" : "/app/knowledge?tab=explorar";
  const urgent = gap.kind === "failure" || gap.kind === "conflict";
  const heading = refs[0]?.title || gap.title;
  return (
    <li className={styles.gap} data-open={open}>
      <button type="button" className={styles.row} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={styles.symbol} data-level={urgent ? "alert" : category(gap.kind)[0] === "Pruebas" ? "test" : "memory"}>
          <Icon size={18} />
        </span>
        <span className="min-w-0">
          <span className="block text-[15px] font-bold leading-snug">{heading}</span>
          <span className="mt-1 block text-[13px] leading-5 text-slate-600">
            <span className={urgent ? "font-semibold text-[#ad3325]" : undefined}>{refs.length ? gap.title : gap.action}</span>
            {examples.length > 0 && <span className="font-mono text-xs"> · {examples[0]}{gap.affected > 1 ? ` +${gap.affected - 1}` : ""}</span>}
          </span>
        </span>
        {refs[0]?.domain && <span className={styles.domain}>{refs[0].domain}</span>}
        <ChevronDown className={styles.chevron} size={17} />
      </button>
      {open && <div className={styles.detail}>
        {refs.length > 0 && <p>{gap.action}</p>}
        {examples.length > 1 && <p className="font-mono text-xs">{examples.join(" · ")}
          {gap.affected > examples.length && ` y ${gap.affected - examples.length} más`}</p>}
        {refs.map(ref => <ReviewSource key={ref.id} source={ref} orgId={orgId} token={token}
          readOnly={data.role === "viewer"} />)}
        <Link className={styles.link} href={href}>
          {gap.run_id ? examples.length > 1 ? "Ver ejecución del primer ejemplo" : "Ver ejecución"
            : gap.kind === "ci" ? "Conectar CI" : href.endsWith("capturar") ? "Documentar" : "Revisar conocimiento"}
          <ArrowUpRight size={15} />
        </Link>
      </div>}
    </li>
  );
}

function Gaps(context: Context) {
  const { data } = context;
  const [limit, setLimit] = useState(6);
  const [filter, setFilter] = useState("");
  const gaps = data.gaps.filter(g => !filter || category(g.kind)[0] === filter);
  const clipped = data.gap_count > data.gaps.length;
  return (
    <section>
      <div className={styles.sectionHeader}>
        <h2 className={styles.heading}>Por revisar <span className={styles.count}>{filter || clipped ? `${gaps.length} de ` : ""}{data.gap_count}</span></h2>
        {data.gaps.length > 0 && <label className={styles.filter}>
          <ListFilter size={15} />
          <select aria-label="Filtrar lagunas" value={filter} onChange={e => { setFilter(e.target.value); setLimit(6); }}>
            <option value="">Todas</option>
            <option>Pruebas</option>
            <option>Memoria</option>
          </select>
          <ChevronDown size={14} />
        </label>}
      </div>
      {clipped && <p className={styles.hint}>El filtro se aplica a las {data.gaps.length} primeras lagunas por prioridad.</p>}
      {gaps.length === 0 && <p className="flex items-center gap-2 py-6 text-sm text-slate-600">
        {filter ? "Ninguna de las lagunas visibles coincide con este filtro." :
          <><Check size={18} />Sin alertas en la evidencia analizada.</>}
      </p>}
      <ul>{gaps.slice(0, limit).map(gap => (
        <Gap key={[gap.kind, ...gap.refs.map(s => s.id), gap.run_id].join(":")} gap={gap} context={context} />
      ))}</ul>
      {gaps.length > limit && <button className={styles.link + " mt-3"} onClick={() => setLimit(limit + 6)}>
        Mostrar más ({gaps.length - limit}) <ArrowDown size={14} />
      </button>}
    </section>
  );
}

export function Overview({ onDrill, ...context }: Context & { onDrill: () => void }) {
  const { data } = context;
  const last = data.drills.find(d => d.metrics && !d.tasks[0]?.solution);
  const current = data.drills.find(d => d.mine && d.state !== "validated");
  return (
    <div className={styles.overview}>
      <Continuity index={data.continuity} />
      <div className={styles.columns}>
        <Gaps {...context} />
        <aside className={styles.aside}>
          <Signals data={data} />
          <section className={styles.last}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.heading}>Relevo</h2>
              {last?.metrics ? <strong>{last.metrics.autonomy}%</strong> : <span className={styles.hint}>Sin evaluar</span>}
            </div>
            <p className="text-sm leading-6 text-slate-600">{last?.metrics ?
              `${last.metrics.independent} de ${last.metrics.total} tareas sin ayuda en el último ensayo validado de ${last.participant}.`
              : "Comprueba qué tareas puede completar otra persona sin pedir ayuda."}</p>
            <button type="button" className={styles.link} onClick={onDrill}>
              {current?.state === "draft" ? "Continuar mi ensayo" : current ? "Ver mi envío" : "Ver simulador"} <ArrowRight size={16} />
            </button>
          </section>
          <Link className={styles.link} href="/app/test-plan">Abrir el plan de pruebas <ChevronRight size={14} /></Link>
        </aside>
      </div>
    </div>
  );
}
