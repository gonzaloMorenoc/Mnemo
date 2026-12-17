"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpDown, RefreshCw } from "lucide-react";
import { loadPortfolio, type PortfolioProject } from "@/lib/api/brain";
import s from "./brain.module.css";

const columns = { blockers: "Bloqueos abiertos", last_review: "Último ensayo", evidence: "Evidencia pendiente" };
type Metric = keyof typeof columns;
type Props = {
  orgId: string; userId: string; token: string; open: (project: PortfolioProject) => void;
};

function detail(row: PortfolioProject, metric: Metric) {
  if (metric === "last_review") return row.last_review
    ? "Último ensayo ordinario validado. Las repeticiones se evalúan por separado."
    : "Aún no se ha validado un ensayo ordinario.";
  if (metric === "blockers") return row.blockers === null
    ? "Sin ensayos validados para evaluar los bloqueos."
    : `Tareas originales sin solución vigente · ${row.blockers - row.repeated}. Bloqueos al repetir · ${row.repeated}.`;
  return row.evidence === null ? "Todavía no hay bloqueos originales que repetir."
    : `Por repetir · ${row.ready}. En curso · ${row.pending}. No comparables por cambio de fuente · ${row.changed}.`;
}

export function Portfolio({ orgId, userId, token, open }: Props) {
  const [sort, setSort] = useState<Metric>("blockers");
  const [ascending, setAscending] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<{ id: string; metric: Metric }>();
  const query = useQuery({
    queryKey: ["brain-portfolio", orgId, userId],
    queryFn: ({ signal }) => loadPortfolio(token, orgId, signal),
    retry: false, refetchOnMount: "always", gcTime: 0,
  });
  if (query.isError || (query.data && query.data.org_id !== orgId)) {
    return <p role="alert" className={s.notice}>No se pudo consultar la cartera. Comprueba los permisos de la organización.
      {" "}<button className={s.link} onClick={() => query.refetch()}>Reintentar</button></p>;
  }
  if (!query.data) return <p role="status">Consultando la cartera…</p>;
  const projects = query.data.projects;
  const term = search.trim().toLocaleLowerCase("es");
  const rows = projects.filter(p => (p.name + " " + p.key).toLocaleLowerCase("es").includes(term))
    .sort((a, b) => {
      const x = a[sort], y = b[sort];
      if (x === null || y === null) return Number(x === null) - Number(y === null);
      const order = sort === "last_review" ? Date.parse(String(x)) - Date.parse(String(y)) : Number(x) - Number(y);
      return (ascending ? order : -order) || a.name.localeCompare(b.name, "es");
    });
  const metrics = Object.keys(columns) as Metric[];
  return <section aria-label="Cartera de proyectos">
    <div className={s.sectionHeader}>
      <input type="search" aria-label="Filtrar proyectos" placeholder="Buscar por nombre o clave"
        className={s.input + " max-w-xs"} value={search} onChange={e => setSearch(e.target.value)} />
      <button className={s.secondary} disabled={query.isFetching} onClick={() => query.refetch()}>
        <RefreshCw size={15} aria-hidden />Actualizar cartera
      </button>
    </div>
    <p className={s.hint}>La evidencia pendiente agrupa soluciones por repetir, en curso o sin comparación válida. Un bloqueo reabierto puede figurar en ambas columnas.</p>
    <div className={s.portfolioGrid + " " + s.portfolioSort}>
      <span className={s.caption} aria-live="polite">{rows.length} de {projects.length} proyectos</span>
      {metrics.map(key => <button key={key} aria-pressed={sort === key} onClick={() => {
        setAscending(sort === key ? !ascending : key === "last_review");
        setSort(key);
      }}>{columns[key]} {sort === key ? <span aria-label={ascending ? "ascendente" : "descendente"}>{ascending ? "↑" : "↓"}</span>
        : <ArrowUpDown size={13} aria-hidden />}</button>)}
    </div>
    {!rows.length && <p className="py-6">{projects.length ? "No hay coincidencias." : "Todavía no hay proyectos activos."}</p>}
    {rows.map(row => {
      const metric = selected?.id === row.id ? selected.metric : undefined;
      return <article key={row.id} className={s.portfolioRow}>
        <div className={s.portfolioGrid}>
          <div><h2 className={s.heading}>{row.name}</h2><p className={s.caption}>{row.key}</p></div>
          {metrics.map(key => {
            const value = row[key];
            const label = value === null ? "Sin datos" : typeof value === "number" ? value
              : new Date(value).toLocaleDateString("es-ES", { dateStyle: "medium" });
            return <button key={key} aria-expanded={metric === key} aria-label={`${row.name} · ${columns[key]} · ${label}`}
              onClick={() => setSelected(metric === key ? undefined : { id: row.id, metric: key })}>
              <span>{columns[key]}</span><b data-empty={value === null}>{label}</b>
            </button>;
          })}
        </div>
        {metric && <div className={s.portfolioDetail}>
          <div><p className={s.caption}>{columns[metric]}</p><p>{detail(row, metric)}</p></div>
          <button type="button" className={s.link} onClick={() => open(row)}>Abrir relevo de {row.name} <ArrowRight size={16} aria-hidden /></button>
        </div>}
      </article>;
    })}
  </section>;
}
