"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Network } from "lucide-react";

import { useAuth } from "@/components/providers/auth-provider";
import { useActiveOrg } from "@/components/providers/org-provider";
import { getGraph, getGaps, getKnowledgeItem, generatePlaywrightTest, openAutomationPr } from "@/lib/api/endpoints";
import type { AutoGenCase, CoverageGap, GeneratedTest, Graph } from "@/lib/api/types";
import { KnowledgeGraphView } from "@/components/graph/knowledge-graph-view";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTooltip } from "@/components/ui/InfoTooltip";

// ─── gap kind labels ──────────────────────────────────────────────────────────

const GAP_KIND_LABEL: Record<string, string> = {
  regla_sin_test: "Regla sin test",
  repo_no_indexado: "Repo sin indexar",
  defecto_sin_conocimiento: "Defecto sin conocimiento",
  dominio_sin_leccion: "Dominio sin lección",
  riesgo_sin_mitigacion: "Riesgo sin mitigación",
};

// ─── severity labels ──────────────────────────────────────────────────────────

const SEVERITY_LABEL: Record<CoverageGap["severity"], string> = {
  alta: "Alta",
  media: "Media",
  baja: "Baja",
};

// ─── severity ordering ────────────────────────────────────────────────────────

const SEVERITY_ORDER: Record<CoverageGap["severity"], number> = {
  alta: 0,
  media: 1,
  baja: 2,
};

function sortGaps(gaps: CoverageGap[]): CoverageGap[] {
  return [...gaps].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
}

// ─── severity badge variant ───────────────────────────────────────────────────

function severityClass(severity: CoverageGap["severity"]): string {
  if (severity === "alta") return "bg-red-100 text-red-700 border-red-200";
  if (severity === "media") return "bg-amber-100 text-amber-700 border-amber-200";
  return "bg-zinc-100 text-zinc-600 border-zinc-200";
}

// ─── severity icon ────────────────────────────────────────────────────────────

const SEVERITY_ICON: Record<CoverageGap["severity"], string> = {
  alta: "▲",
  media: "◆",
  baja: "▼",
};

// ─── GapTestSection ───────────────────────────────────────────────────────────

function GapTestSection({ gap, accessToken, activeOrgId }: {
  gap: CoverageGap; accessToken: string; activeOrgId: string;
}) {
  const [result, setResult] = useState<GeneratedTest | null>(null);
  const genMut = useMutation({
    mutationFn: async () => {
      const item = await getKnowledgeItem(accessToken, { org_id: activeOrgId, id: gap.affected[0] });
      const steps = [item.challenge, item.approach, item.outcome].filter(Boolean) as string[];
      const autoCase: AutoGenCase = { title: item.title, steps };
      return generatePlaywrightTest(accessToken, {
        case: autoCase,
        org_id: activeOrgId,
      });
    },
    onSuccess: (r) => setResult(r),
    onError: () => toast.error("No se pudo generar el test"),
  });
  const prMut = useMutation({
    mutationFn: () => openAutomationPr(accessToken, {
      org_id: activeOrgId, code: result!.code, filename: result!.filename,
    }),
    onSuccess: (r) => toast.success(`PR abierto: ${r.pr_url}`),
    onError: () => toast.error("No se pudo abrir el PR — configura GitHub en Integraciones"),
  });
  return (
    <div className="mt-2">
      <Button size="sm" variant="outline" disabled={genMut.isPending}
        onClick={() => genMut.mutate()} data-testid={`gap-generate-${gap.affected[0]}`}>
        {genMut.isPending ? "Generando…" : "Generar test Playwright"}
      </Button>
      {result && (
        <div className="mt-2">
          <pre className="rounded bg-zinc-900 text-zinc-100 p-3 text-xs overflow-x-auto whitespace-pre-wrap">{result.code}</pre>
          <Button size="sm" className="mt-2" disabled={prMut.isPending} onClick={() => prMut.mutate()}>
            {prMut.isPending ? "Abriendo PR…" : "Abrir draft PR"}
          </Button>
        </div>
      )}
    </div>
  );
}

// ─── empty graph ──────────────────────────────────────────────────────────────

const EMPTY_GRAPH: Graph = { nodes: [], edges: [] };

// ─── page ─────────────────────────────────────────────────────────────────────

export default function GraphPage() {
  const { accessToken, user } = useAuth();
  const { activeOrgId, isLoading } = useActiveOrg();

  const graphQuery = useQuery({
    queryKey: ["graph", activeOrgId, user?.id],
    queryFn: () => getGraph(accessToken!, { org_id: activeOrgId! }),
    enabled: !!accessToken && !!activeOrgId,
  });

  // Dos fases: los gaps deterministas llegan al instante (sin LLM) y se muestran
  // ya; las recomendaciones redactadas por el LLM los sustituyen cuando llegan.
  // Antes el panel se quedaba en skeletons ~20 s esperando al LLM.
  const gapsFastQuery = useQuery({
    queryKey: ["graph-gaps", activeOrgId, user?.id, "fast"],
    queryFn: () => getGaps(accessToken!, { org_id: activeOrgId!, recommendations: false }),
    enabled: !!accessToken && !!activeOrgId,
  });
  const gapsQuery = useQuery({
    queryKey: ["graph-gaps", activeOrgId, user?.id],
    queryFn: () => getGaps(accessToken!, { org_id: activeOrgId! }),
    enabled: !!accessToken && !!activeOrgId,
  });

  // Degrade on errors — toast once (not on every re-render)
  useEffect(() => {
    if (graphQuery.isError) {
      toast.error((graphQuery.error as Error).message ?? "Error al cargar el grafo");
    }
  }, [graphQuery.isError, graphQuery.error]);

  // Si solo falla la versión con recomendaciones de la IA (LLM caído) pero los huecos
  // rápidos ya están en pantalla, avisar en cada visita sería ruido.
  const gapsFailed = gapsQuery.isError && gapsFastQuery.isError;
  useEffect(() => {
    if (gapsFailed) {
      toast.error((gapsQuery.error as Error).message ?? "Error al cargar los gaps");
    }
  }, [gapsFailed, gapsQuery.error]);

  const graph = graphQuery.data ?? EMPTY_GRAPH;
  const gaps = gapsQuery.data ?? gapsFastQuery.data;
  const sortedGaps = sortGaps(gaps ?? []);
  function count(kind: Graph["nodes"][number]["type"], label: string) {
    const n = graph.nodes.filter(node => node.type === kind).length;
    return n + " " + label + (n === 1 ? "" : "s");
  }

  return <div className="space-y-7 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl">Grafo de conocimiento</h1>
        <p className="text-sm text-slate-600">Conexiones entre las últimas 200 fichas activas de la organización.</p>
      </div>
      {graphQuery.isSuccess && !!graph.nodes.length && <span className="font-mono text-xs font-medium text-primary">
        {count("domain", "dominio")} · {count("knowledge", "ficha")} · {count("defect", "defecto")}
      </span>}
    </header>
    {isLoading ? <Skeleton data-testid="graph-loading-skeleton" className="h-96" />
      : !activeOrgId ? <p>Selecciona una organización para ver el grafo de conocimiento.</p>
      : <>
        {graphQuery.isError ? <div role="alert" className="space-y-3">
          <p>No se pudo cargar el grafo.</p>
          <Button size="sm" variant="outline" onClick={() => graphQuery.refetch()}>Reintentar</Button>
        </div> : graphQuery.isPending ? <Skeleton className="h-96" data-testid="graph-loading-skeleton" />
          : !graph.nodes.length ? <EmptyState
            icon={Network} title="Aún no hay conocimiento suficiente"
            description="Captura o aprueba una ficha para ver qué dominio y qué defectos documenta."
            actionHref="/app/knowledge?tab=capturar" actionLabel="Capturar conocimiento" />
            : <div data-testid="graph-view-container">
              <KnowledgeGraphView key={activeOrgId} graph={graph} />
            </div>}
        <section>
          <h2 className="mb-3 flex items-center gap-2 font-display text-[27px] font-semibold tracking-tight">
            Huecos de cobertura
            <InfoTooltip label="Qué son: huecos de cobertura"
              content="Se ordenan por impacto y recurrencia. Una regla crítica sin prueba o un defecto que se repite cinco veces tienen prioridad alta." />
          </h2>
          {gapsFailed ? <div role="alert" className="flex flex-wrap items-center gap-3">
            <p>No se pudo comprobar la cobertura.</p>
            <Button size="sm" variant="outline" onClick={() => { gapsFastQuery.refetch(); gapsQuery.refetch(); }}>Reintentar</Button>
          </div> : !gaps ? <Skeleton className="h-24" data-testid="gaps-loading-skeleton" />
            : !gaps.length ? <p className="text-sm text-slate-600">No se detectaron gaps de cobertura.</p> : null}
          {gapsQuery.isFetching && !gapsQuery.data && gapsFastQuery.data &&
            <p className="mb-3 text-xs text-slate-600" role="status">Afinando recomendaciones con IA…</p>}
          <ul aria-label="Gaps de cobertura" className="divide-y border-y">
            {sortedGaps.map(gap => (
              <li key={JSON.stringify([activeOrgId, gap.kind, gap.affected, gap.title])}
                className="grid items-start gap-3 py-5 sm:grid-cols-[9rem_minmax(0,1fr)]">
                <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-start">
                  <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium ${severityClass(gap.severity)}`}
                    data-testid={`gap-severity-${gap.severity}`}>
                    <span aria-hidden="true">{SEVERITY_ICON[gap.severity]}</span>
                    {SEVERITY_LABEL[gap.severity] ?? gap.severity}
                  </span>
                  <span className="text-xs text-slate-600" data-testid={`gap-kind-${gap.kind}`}>
                    {GAP_KIND_LABEL[gap.kind] ?? gap.kind}
                  </span>
                </div>
                <div className="space-y-1">
                  <h3 className="font-semibold">{gap.title}</h3>
                  <p className="text-sm leading-6 text-slate-600">{gap.recommendation}</p>
                  {gap.affected.length > 0 && <p className="text-xs text-slate-500">
                    {gap.affected.length} {gap.affected.length === 1 ? "elemento afectado" : "elementos afectados"}
                  </p>}
                  {gap.kind === "regla_sin_test" && !!gap.affected.length && accessToken &&
                    <GapTestSection gap={gap} accessToken={accessToken} activeOrgId={activeOrgId} />}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </>}
  </div>;
}
