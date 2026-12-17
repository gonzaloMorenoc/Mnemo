"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/components/providers/auth-provider";
import { useActiveOrg } from "@/components/providers/org-provider";
import {
  listKnowledge,
  getGaps,
  listRuns,
  getCalibrationMetrics,
  listKnowledgeProposals,
  getCertificate,
} from "@/lib/api/endpoints";
import { SetupChecklist, type SetupStep } from "@/components/dashboard/SetupChecklist";
import { RotationRiskMap } from "@/components/continuity/RotationRiskMap";
import { LatestReleaseHero } from "@/components/dashboard/LatestReleaseHero";
import { Sparkline } from "@/components/dashboard/charts/Sparkline";
import { RadialGauge } from "@/components/dashboard/charts/RadialGauge";
import { VerdictBar } from "@/components/dashboard/charts/VerdictBar";
import { NAV_ITEMS } from "@/components/layout/nav";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { VerdictBadge } from "@/components/ui/verdict-badge";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import type { ExecutionManifest } from "@/lib/api/types";

const QUICK_ACCESS_HREFS = ["/app/continuity", "/app/onboarding", "/app/knowledge"] as const;
const quickAccessItems = NAV_ITEMS.filter((item) =>
  (QUICK_ACCESS_HREFS as readonly string[]).includes(item.href),
);

function KpiError() {
  return <p role="alert" className="text-sm text-red-700">No se pudo cargar. Recarga la página para reintentar.</p>;
}

function tally(items: (string | null | undefined)[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of items) if (it) out[it] = (out[it] ?? 0) + 1;
  return out;
}

function VizCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 border-t border-[#cfd8e9] py-4">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[.1em] text-zinc-500">{title}</p>
      <div className="flex-1">{children}</div>
    </section>
  );
}

export default function DashboardPage() {
  const { accessToken } = useAuth();
  const { activeOrgId, isLoading: orgLoading } = useActiveOrg();
  const orgId = activeOrgId || "";
  const enabled = Boolean(accessToken && orgId);
  // Sin retry:false: los reintentos del QueryClient cubren el arranque en frío
  // (502/504) y no repiten un 4xx.
  const opts = { enabled } as const;

  const knowledge = useQuery({ queryKey: ["knowledge", orgId], queryFn: () => listKnowledge(accessToken!, orgId), ...opts });
  const gaps = useQuery({ queryKey: ["gaps", orgId, "count"], queryFn: () => getGaps(accessToken!, { org_id: orgId, recommendations: false }), ...opts });
  const runs = useQuery({ queryKey: ["runs", orgId, "dashboard"], queryFn: () => listRuns(accessToken!, orgId, { limit: 20 }), ...opts });
  const calibration = useQuery({ queryKey: ["calibration", orgId], queryFn: () => getCalibrationMetrics(accessToken!, orgId), ...opts });
  const proposals = useQuery({ queryKey: ["knowledge-proposals", orgId], queryFn: () => listKnowledgeProposals(accessToken!, orgId), ...opts });

  const latest = runs.data?.[0];
  // Manifiesto del acta del último run (para el héroe). 404 si no tiene acta → null.
  const cert = useQuery({
    queryKey: ["certificate", latest?.id, "dashboard"],
    queryFn: () => getCertificate(accessToken!, latest!.id),
    enabled: Boolean(accessToken && latest?.id),
    retry: false,
  });

  if (!orgLoading && !orgId) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Panel de control</h1>
        <Card className="p-6">
          <p className="text-sm text-zinc-700">Crea o únete a una organización para empezar.</p>
          <Button asChild className="mt-3"><Link href="/app/org">Ir a Organización</Link></Button>
        </Card>
      </div>
    );
  }

  const hasRuns = (runs.data?.length ?? 0) > 0;
  const hasKnowledge = (knowledge.data?.length ?? 0) > 0;
  // La historia de continuidad: datos → el porqué → el oficio → el índice → el acta.
  const steps: SetupStep[] = [
    { n: 1, title: "Importa el primer run del proyecto", description: "Sube un informe de tests (JUnit, Playwright, Allure…) o conecta tu CI con un token.", href: "/app/autopilot", cta: "Subir informe", done: hasRuns },
    { n: 2, title: "Etiqueta un fallo con su porqué", description: "La razón que das al etiquetar es lo que heredará quien llegue.", href: "/app/defects", cta: "Etiquetar", done: (calibration.data?.total ?? 0) > 0 },
    { n: 3, title: "Documenta el oficio del proyecto", description: "Anota cómo preparar el entorno o importa lo que ya tenéis en Jira o Confluence.", href: "/app/knowledge?tab=capturar", cta: "Documentar", done: hasKnowledge },
    { n: 4, title: "Mira el índice de continuidad", description: "Cuánto sabe Mnemo de cada proyecto y qué le falta.", href: "/app/continuity", cta: "Ver índice", done: hasRuns && hasKnowledge },
    { n: 5, title: "Emite el acta de traspaso", description: "Firmada y verificable sin cuenta, para cuando alguien rota.", href: "/app/continuity", cta: "Emitir acta", done: false, highlight: true },
  ];
  // Solo ofrecer la configuración inicial tras comprobar los tres inventarios.
  const checklistUnavailable = orgLoading || !runs.isSuccess || !knowledge.isSuccess || !calibration.isSuccess;

  if (!checklistUnavailable && !hasRuns && !hasKnowledge) {
    return <div className="mt-3 max-w-5xl space-y-8">
      <header>
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[.15em] text-primary">Primer proyecto</p>
        <h1 className="text-2xl">Pon Mnemo en marcha</h1>
        <p className="max-w-2xl text-sm leading-6 text-slate-600">
          Empieza con un informe de pruebas o con una decisión que ya conoces. Utiliza el mismo nombre de proyecto para relacionarlos.
        </p>
      </header>
      <div className="grid items-start gap-8 xl:grid-cols-[1.8fr_1fr]">
        <SetupChecklist steps={steps} />
        <aside className="rounded-xl border border-[#d1dfff] bg-[#e9efff] p-6">
          <h2 className="font-display text-[26px] font-semibold leading-tight tracking-tight">¿Aún no tienes pruebas?</h2>
          <p className="mt-3 text-sm leading-6 text-slate-700">Escribe una regla de negocio. Por ejemplo, ¿qué ocurre si un cliente solicita dos veces la misma devolución?</p>
          <Link className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-primary hover:underline" href="/app/knowledge?tab=capturar">
            Crear una ficha <ArrowRight size={16} aria-hidden />
          </Link>
        </aside>
      </div>
    </div>;
  }

  const m = calibration.data;
  const nGapsAlta = (gaps.data ?? []).filter((g) => g.severity === "alta").length;
  const nPending = proposals.data?.length ?? 0;
  const recentRuns = runs.data ?? [];
  const manifest = (cert.data?.canonical_json?.execution_manifest ?? null) as ExecutionManifest | null;

  // Serie de riesgo cronológica (listRuns viene desc), sin nulos.
  const riskSeries = recentRuns.map((r) => r.risk_score).reverse().filter((v): v is number => v != null);
  const verdictCounts = tally(recentRuns.map((r) => r.verdict));
  const accuracy = m && m.total > 0 ? m.accuracy : null;
  const gapsBySeverity = tally((gaps.data ?? []).map((g) => g.severity));

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Panel de control</h1>
          <p className="text-sm text-zinc-500">Continuidad y resultados de todos los proyectos de la organización.</p>
        </div>
        <Button asChild className="rounded-lg">
          <Link href="/app/brain">Abrir Project Brain <ArrowRight size={16} aria-hidden /></Link>
        </Button>
      </header>

      {/* ── Continuidad: lo primero, es la tesis del producto ── */}
      {accessToken && orgId && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="mb-1 font-[family-name:var(--font-editorial)] text-[26px] font-semibold leading-tight tracking-tight">Riesgo de rotación</h2>
              <p className="text-xs text-zinc-500">Índice de continuidad sobre 100. Los proyectos con menor puntuación son los más expuestos.</p>
            </div>
            <Link href="/app/continuity" className="text-xs font-medium text-primary hover:underline">
              Ver continuidad →
            </Link>
          </div>
          <RotationRiskMap
            accessToken={accessToken}
            orgId={orgId}
            limit={3}
            hrefFor={(p) => `/app/continuity?project=${encodeURIComponent(p)}`}
          />
        </Card>
      )}

      {/* ── Héroe + precisión ── */}
      <div className="grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.9fr)_minmax(270px,1fr)]">
        <div className="min-w-0 space-y-6">
          {runs.isError ? (
            <Card className="p-5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[.1em] text-zinc-500">Última entrega</p>
              <KpiError />
            </Card>
          ) : runs.isPending ? (
            <Skeleton className="h-40 rounded-xl" />
          ) : latest ? (
            <LatestReleaseHero run={latest} manifest={manifest} certified={Boolean(cert.data)} />
          ) : (
            <Card className="p-5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[.1em] text-zinc-500">Última entrega</p>
              <p className="mt-2 text-sm text-zinc-500">Sube el primer informe de pruebas o conecta tu CI.</p>
              <Link href="/app/autopilot" className="mt-3 inline-block text-xs font-medium text-primary hover:underline">Subir un informe →</Link>
            </Card>
          )}

          {/* ── Tendencia + distribución ── */}
          <div className="grid gap-5 sm:grid-cols-2">
            <VizCard title={`Tendencia de riesgo${riskSeries.length ? ` · ${riskSeries.length} ejecuciones` : ""}`}>
              {runs.isError ? (
                <KpiError />
              ) : runs.isPending ? (
                <Skeleton className="h-8 w-full" />
              ) : riskSeries.length >= 3 ? (
                <Sparkline values={riskSeries} ariaLabel={`Riesgo: de ${riskSeries[0]} a ${riskSeries[riskSeries.length - 1]} en los últimos ${riskSeries.length} runs`} />
              ) : (
                <p className="text-sm text-zinc-500">La tendencia aparece a partir de tres ejecuciones con riesgo calculado.</p>
              )}
            </VizCard>
            <VizCard title="Veredictos recientes">
              {runs.isError ? (
                <KpiError />
              ) : runs.isPending ? (
                <Skeleton className="h-16 w-full" />
              ) : (
                <VerdictBar counts={verdictCounts} />
              )}
            </VizCard>
          </div>

          {/* ── Runs recientes (5) ── */}
          {recentRuns.length > 0 && (
            <Card className="p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-[family-name:var(--font-editorial)] text-2xl font-semibold tracking-tight">Ejecuciones recientes</h3>
                <Link href="/app/autopilot" className="text-xs text-zinc-500 hover:text-zinc-900">Autopilot →</Link>
              </div>
              <ul className="divide-y divide-zinc-100">
                {recentRuns.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/app/autopilot?run=${encodeURIComponent(r.id)}`}
                      className="-mx-2 flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-2 text-sm hover:bg-zinc-50"
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <span className="font-medium text-zinc-900">{r.project}</span>
                        <span className="ml-2 text-xs text-zinc-500">{r.created_at ? new Date(r.created_at).toLocaleString("es-ES") : ""}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {r.failures > 0 && <Badge>{r.failures} {r.failures === 1 ? "fallo" : "fallos"}</Badge>}
                        <VerdictBadge verdict={r.verdict} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="min-w-0">
          <VizCard title="Precisión del motor">
            {calibration.isError ? (
              <KpiError />
            ) : calibration.isPending ? (
              <Skeleton className="h-16 w-full" />
            ) : accuracy != null ? (
              <div className="space-y-1">
                <RadialGauge value={accuracy} ariaLabel={`Precisión del motor: ${Math.round(accuracy * 100)}%`} />
                <p className="flex items-center gap-1 text-xs text-zinc-500">
                  {m!.familias_calibradas} familias calibradas <InfoTooltip term="precision_motor" />
                </p>
              </div>
            ) : (
              <p className="text-sm text-zinc-500">Sin calibrar — etiqueta familias en Defect DNA.</p>
            )}
          </VizCard>

          {/* ── Memoria + gaps ── */}
          <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-1">
            <VizCard title="Memoria de QA">
              {knowledge.isError ? (
                <KpiError />
              ) : knowledge.isPending ? (
                <Skeleton className="h-12 w-24" />
              ) : (
                <>
                  <p className="mb-1 font-[family-name:var(--font-editorial)] text-4xl font-semibold tracking-tight text-zinc-900">{knowledge.data?.length ?? 0}</p>
                  <p className="text-xs text-zinc-500">
                    lecciones, reglas y riesgos capturados
                    {nPending > 0 && <span className="ml-1 font-medium text-amber-600">· {nPending} propuesta{nPending === 1 ? "" : "s"} de la IA por revisar</span>}
                  </p>
                </>
              )}
              <Link href="/app/knowledge" className="mt-2 inline-block text-sm font-semibold text-primary hover:underline">Conocimiento →</Link>
            </VizCard>
            <VizCard title="Lagunas de cobertura">
              {gaps.isError ? (
                <KpiError />
              ) : gaps.isPending ? (
                <Skeleton className="h-12 w-24" />
              ) : (
                <>
                  <p className="mb-1 font-[family-name:var(--font-editorial)] text-4xl font-semibold tracking-tight text-zinc-900">{gaps.data?.length ?? 0}</p>
                  <p className="text-xs text-zinc-500">
                    {nGapsAlta > 0 ? <span className="font-medium text-red-600">{nGapsAlta} de severidad alta</span> : "sin severidad alta"}
                    {(gapsBySeverity.media ?? 0) > 0 ? ` · ${gapsBySeverity.media} media` : ""}
                    {(gapsBySeverity.baja ?? 0) > 0 ? ` · ${gapsBySeverity.baja} baja` : ""}
                  </p>
                </>
              )}
              <Link href="/app/graph" className="mt-2 inline-block text-sm font-semibold text-primary hover:underline">Ver lagunas →</Link>
            </VizCard>
          </div>
        </div>
      </div>

      {!checklistUnavailable && (!hasRuns || !hasKnowledge) && (
        <section>
          <h2 className="mb-5 font-display text-3xl font-semibold tracking-tight">Pon Mnemo en marcha</h2>
          <SetupChecklist steps={steps} />
        </section>
      )}

      <div className="space-y-2">
        <h3 className="text-sm font-medium text-zinc-700">Accesos rápidos</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          {quickAccessItems.map(({ href, label }) => (
            <Button key={href} asChild variant="outline"><Link href={href}>{label}</Link></Button>
          ))}
        </div>
      </div>
    </div>
  );
}
