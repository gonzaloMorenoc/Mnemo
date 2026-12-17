"use client";

import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/components/providers/auth-provider";
import { getBriefing } from "@/lib/api/endpoints";
import { Skeleton } from "@/components/ui/skeleton";
import { VerdictBadge } from "@/components/ui/verdict-badge";

export function BriefingCard({ runId }: { runId: string }) {
  const { accessToken, user } = useAuth();
  const query = useQuery({
    queryKey: ["briefing", runId, user?.id],
    queryFn: () => getBriefing(accessToken!, runId),
    enabled: Boolean(accessToken && runId),
    retry: false,
  });
  const b = query.data;
  return (
    <section className="space-y-4 rounded-xl border border-[#d1dfff] bg-[#e9efff] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-[27px] font-semibold leading-tight tracking-tight">Resumen ejecutivo</h2>
        {b && <VerdictBadge verdict={b.verdict} />}
      </div>
      {b ? (
        <div className="space-y-3 text-sm leading-6 text-slate-700">
          <p className="text-base font-medium text-slate-900">{b.summary}</p>
          <p><strong className="text-zinc-900">Recomendación:</strong> {b.recommendation}</p>
          {b.highlights.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5">
              {b.highlights.map((h: string, i: number) => <li key={i}>{h}</li>)}
            </ul>
          )}
        </div>
      ) : query.isError ? (
        <p className="text-sm text-zinc-500">Resumen no disponible.</p>
      ) : (
        <div className="space-y-2" data-testid="briefing-loading-skeleton">
          <Skeleton className="h-4 w-full rounded" />
          <Skeleton className="h-4 w-5/6 rounded" />
          <Skeleton className="h-4 w-4/6 rounded" />
        </div>
      )}
    </section>
  );
}
