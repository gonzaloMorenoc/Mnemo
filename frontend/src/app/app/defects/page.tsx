"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/components/providers/auth-provider";
import { useActiveOrg } from "@/components/providers/org-provider";
import { getDefects, getDefectLineage, analyzeRootCause } from "@/lib/api/endpoints";
import type { DefectFamilyResponse, FailureRef } from "@/lib/api/types";
import { ArrowUpRight, BookOpen, Dna, Search } from "lucide-react";

import { FamilyLabelControl } from "@/components/autopilot/FamilyLabelControl";
import { FamilyMemoryPanel } from "@/components/defects/FamilyMemoryPanel";
import { CategoryBadge, CATEGORY_LABEL } from "@/components/ui/category-badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTooltip } from "@/components/ui/InfoTooltip";

function RootCausePanel({ token, defectId }: { token: string; defectId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(regenerate = false) {
    setBusy(true);
    setError(null);
    try {
      const r = await analyzeRootCause(token, defectId, regenerate);
      setText(r.root_cause);
    } catch {
      setError("No se pudo generar el análisis. Vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-zinc-100 pt-3">
      <div className="flex items-center gap-1">
        <Button onClick={() => run(false)} disabled={busy} className="text-xs">
          {busy ? "Analizando…" : "Analizar causa raíz"}
        </Button>
        <InfoTooltip content="Usa el LLM; puede tardar unos segundos." label="Ayuda: Analizar causa raíz" />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {text && (
        <div className="space-y-2">
          <p className="text-xs text-zinc-500">Sugerencia generada por IA — revísala.</p>
          <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg bg-zinc-50 p-3 text-sm text-zinc-700">{text}</pre>
          <Button onClick={() => run(true)} disabled={busy} className="text-xs">Regenerar</Button>
        </div>
      )}
    </div>
  );
}

export default function DefectsPage() {
  const { accessToken, user } = useAuth();
  const { activeOrgId, isLoading } = useActiveOrg();
  const query = useQuery({
    queryKey: ["defects", activeOrgId, user?.id],
    queryFn: () => getDefects(accessToken!, activeOrgId),
    enabled: Boolean(accessToken && activeOrgId),
  });

  return <div className="space-y-7 [overflow-wrap:anywhere]">
    <header>
      <h1 className="flex items-center gap-2 text-2xl">Defect DNA
        <InfoTooltip term="familia_defectos" label="Qué es: Defect DNA" />
      </h1>
      <p className="text-sm text-slate-600">Sigue un mismo fallo a través de los proyectos de la organización.</p>
    </header>
    {isLoading ? <Skeleton className="h-56" /> : !activeOrgId ? <p>Selecciona una organización para ver sus defectos.</p>
      : query.isError ? <div role="alert" className="space-y-3">
        <p>No se pudieron cargar las familias de defecto.</p>
        <Button variant="outline" onClick={() => query.refetch()}>Reintentar</Button>
      </div> : query.isPending ? <Skeleton className="h-56" />
      : !query.data.length ? <EmptyState icon={Dna} title="Aún no hay familias de fallos"
        description="Cuando analices un informe, los fallos con una firma de error parecida se agruparán aquí."
        actionHref="/app/autopilot" actionLabel="Analizar un informe" />
      : accessToken && <Families key={JSON.stringify([activeOrgId, user?.id])} families={query.data}
        token={accessToken} org={activeOrgId} userId={user?.id} />}
  </div>;
}

const heading = "font-display text-[27px] font-semibold leading-tight tracking-tight";
const caption = "font-mono text-[11px] font-semibold uppercase tracking-[.13em] text-primary";
const filters = ["Todas", "Sin lección", "Sin etiqueta"];

function Families({ families, token, org, userId }: {
  families: DefectFamilyResponse[]; token: string; org: string; userId?: string;
}) {
  const [selected, setSelected] = useState(() => new URLSearchParams(window.location.search).get("family"));
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(filters[0]);
  const term = search.trim().toLocaleLowerCase("es");
  const matches = families.filter(f =>
    (filter !== "Sin lección" || !f.has_lesson) &&
    (filter !== "Sin etiqueta" || !f.label || f.label === "unknown") &&
    [f.title, ...f.projects].some(v => v.toLocaleLowerCase("es").includes(term)));
  const max = Math.max(1, families[0].occurrence_count);
  // Solo consultar el linaje si el enlace pertenece a la organización visible.
  const current = selected ? matches.find(f => f.id === selected) : matches[0];
  const lineage = useQuery({
    queryKey: ["lineage", current?.id, org, userId],
    queryFn: () => getDefectLineage(token, current!.id),
    enabled: !!current,
  });

  function select(id: string | null) {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("family", id);
    else url.searchParams.delete("family");
    window.history.replaceState(null, "", url);
  }

  return <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:gap-9">
    <section className="min-w-0 space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className={heading}>Familias</h2>
        <span aria-live="polite" className="font-mono text-xs text-slate-600">{matches.length} de {families.length}</span>
      </div>
      <label className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 focus-within:ring-2 focus-within:ring-primary">
        <Search size={16} aria-hidden />
        <input type="search" value={search} aria-label="Buscar familia o proyecto" placeholder="Buscar familia o proyecto"
          className="h-10 w-full min-w-0 bg-transparent outline-none sm:text-sm"
          onChange={e => { setSearch(e.target.value); select(null); }} />
      </label>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar familias">
        {filters.map(name => <button key={name} type="button" aria-pressed={name === filter}
          className="min-h-9 rounded-md px-2.5 text-[13px] font-semibold text-slate-600 hover:bg-slate-100 aria-pressed:bg-[#e6edff] aria-pressed:text-primary"
          onClick={() => { setFilter(name); select(null); }}>{name}</button>)}
      </div>
      {!matches.length ? <div className="space-y-2 py-4 text-sm">
        <p>No hay familias con esos filtros.</p>
        <button className="font-semibold text-primary" onClick={() => { setSearch(""); setFilter(filters[0]); select(null); }}>Ver todas</button>
      </div> : <>
        <select className="h-12 w-full min-w-0 rounded-lg border bg-white px-2 lg:hidden"
          aria-label="Elegir familia" value={current?.id ?? ""} onChange={e => select(e.target.value)}>
          {!current && <option value="" disabled>Elige una familia</option>}
          {matches.map(f => <option key={f.id} value={f.id}>{f.occurrence_count} × {f.title}</option>)}
        </select>
        <ul className="hidden max-h-[72vh] divide-y overflow-y-auto border-y lg:block">
          {matches.map(f => <li key={f.id}>
            <button type="button" aria-pressed={f.id === current?.id} onClick={() => select(f.id)}
              className="block w-full border-l-[3px] border-transparent px-3 py-4 text-left hover:bg-slate-100 focus-visible:-outline-offset-2 aria-pressed:border-primary aria-pressed:bg-[#e9efff]">
              <span className="flex items-start justify-between gap-3 text-sm font-semibold">
                {f.title}
                <span className="flex shrink-0 items-center gap-2 font-mono text-primary">
                  {f.has_lesson && <BookOpen size={14} aria-label="Tiene lección en la memoria" />}
                  {f.occurrence_count}×
                </span>
              </span>
              <span className="my-2 block h-[3px] bg-[#dbe2f1]" aria-hidden>
                <span className="block h-full bg-[#4666c8]" style={{ width: (100 * f.occurrence_count / max) + "%" }} />
              </span>
              <span className="block text-xs leading-5 text-slate-600">
                {CATEGORY_LABEL[f.label || "unknown"] ?? f.label}
                {!!f.projects.length && " · " + f.projects.join(" · ")}
              </span>
            </button>
          </li>)}
        </ul>
      </>}
    </section>
    {!!matches.length && (!current ? <div className="space-y-3 rounded-xl bg-[#e9efff] p-6 text-sm">
      <p>La familia del enlace no está en esta selección.</p>
      <Button variant="outline" onClick={() => select(null)}>Ver primera familia</Button>
    </div> : <section key={current.id} className="min-w-0">
      <div className="space-y-3 rounded-xl border border-[#d1dfff] bg-[#e9efff] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className={caption}>{current.occurrence_count} {current.occurrence_count === 1 ? "aparición" : "apariciones"}</span>
          <CategoryBadge category={current.label || "unknown"} />
        </div>
        <h2 className="font-display text-[30px] font-semibold leading-[1.12] tracking-tight sm:text-[35px]">{current.title}</h2>
        <p className="text-sm text-slate-700">{current.projects.join(" · ")}</p>
        {lineage.data?.family?.label_reason && <blockquote className="border-l-2 border-primary pl-3 text-sm leading-6">
          {lineage.data.family.label_reason}
        </blockquote>}
      </div>
      {lineage.isPending ? <Skeleton className="mt-4 h-40" />
        : lineage.isError || !lineage.data.family ? <div role="alert" className="space-y-2 py-4">
          <p>No se pudo cargar el linaje de la familia.</p>
          <Button variant="outline" onClick={() => lineage.refetch()}>Reintentar</Button>
        </div> : <>
          <History failures={lineage.data.failures} />
          <FamilyMemoryPanel token={token} orgId={org} familyId={current.id} />
          <RootCausePanel token={token} defectId={current.id} />
          <FamilyLabelControl familyId={current.id} currentLabel={current.label} currentReason={lineage.data.family.label_reason} />
        </>}
    </section>)}
  </div>;
}

function History({ failures }: { failures: FailureRef[] }) {
  const [expanded, setExpanded] = useState(false);
  const recent = [...failures].sort((a, b) => (b.created_at ? Date.parse(b.created_at) : 0) - (a.created_at ? Date.parse(a.created_at) : 0));
  return <section className="py-5">
    <h3 className="mb-4 flex items-center gap-2 font-semibold">Linaje
      <InfoTooltip term="linaje" label="Qué es: Linaje de defecto" />
    </h3>
    {!recent.length && <p className="text-sm">Sin apariciones registradas.</p>}
    <ol className="ml-1 border-l border-[#a5baf5] pl-5">
      {(expanded ? recent : recent.slice(0, 3)).map(f => <li key={f.id} className="relative pb-4 last:pb-0">
        <span className="absolute -left-[25px] top-1 size-[9px] rounded-full border-2 border-primary bg-white" />
        <div className="flex flex-wrap justify-between gap-x-4 text-xs text-slate-600">
          <span>{[f.project, f.source, f.error_type].filter(Boolean).join(" · ")}</span>
          {f.created_at && <time dateTime={f.created_at}>{new Date(f.created_at).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" })}</time>}
        </div>
        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="font-mono text-[13px]">{f.test_name}</span>
          {f.run_id && <Link href={`/app/autopilot?run=${encodeURIComponent(f.run_id)}`}
            aria-label={`Ver ejecución de ${f.test_name}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            Ver ejecución <ArrowUpRight size={13} aria-hidden />
          </Link>}
        </div>
      </li>)}
    </ol>
    {recent.length > 3 && <button className="mt-2 min-h-9 px-1 text-sm font-semibold text-primary" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "Ver menos" : `Ver las ${recent.length} apariciones registradas`}</button>}
  </section>;
}
