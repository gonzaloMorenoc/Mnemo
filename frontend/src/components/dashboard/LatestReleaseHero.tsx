import Link from "next/link";

import type { ExecutionManifest, RunListItem } from "@/lib/api/types";
import { VerdictBadge } from "@/components/ui/verdict-badge";
import { RiskMeter } from "@/components/dashboard/charts/RiskMeter";

export function LatestReleaseHero({
  run,
  manifest,
  certified,
}: {
  run: RunListItem;
  manifest: ExecutionManifest | null;
  certified: boolean;
}) {
  // El riesgo no aplica en sin_confirmar (o si el run no trae score) → "—", no 0.
  const riskScore = run.verdict === "sin_confirmar" || run.risk_score == null ? null : run.risk_score;
  return (
    <section className="rounded-xl border border-[#d5e0fd] bg-[#e9efff] p-5">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[.1em] text-primary">Última entrega</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className="text-base"><VerdictBadge verdict={run.verdict} /></span>
        {certified && (
          <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-2 py-0.5 text-xs font-medium text-primary">
            acta firmada ✓
          </span>
        )}
      </div>
      <p className="mt-3 font-[family-name:var(--font-editorial)] text-3xl font-semibold tracking-tight text-zinc-900 [overflow-wrap:anywhere]">{run.project}</p>
      <div className="mt-2 flex items-center gap-3 text-xs font-semibold">
        Riesgo
        <RiskMeter score={riskScore} />
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        {manifest
          ? `${manifest.total} tests · ${manifest.passed} ✓ · ${manifest.failed} ✗`
          : `${run.failures} fallo${run.failures === 1 ? "" : "s"}`}
        {run.commit_sha ? ` · commit ${run.commit_sha.slice(0, 8)}` : ""}
        {run.created_at ? ` · ${new Date(run.created_at).toLocaleString("es-ES")}` : ""}
      </p>
      <Link href={`/app/autopilot?run=${encodeURIComponent(run.id)}`} className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">
        Ver run →
      </Link>
    </section>
  );
}
