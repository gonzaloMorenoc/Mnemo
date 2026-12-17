"use client";

import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/components/providers/auth-provider";
import { getTriageVerdicts } from "@/lib/api/endpoints";

const MIN_POR_FALLO = 15;

export function RoiPanel({ runId }: { runId: string }) {
  const { accessToken, user } = useAuth();
  const query = useQuery({
    queryKey: ["triage", runId, user?.id],
    queryFn: () => getTriageVerdicts(accessToken!, runId),
    enabled: Boolean(accessToken && runId),
    retry: false,
  });
  if (query.isPending) return <p role="status" className="p-5">Calculando el ahorro…</p>;
  if (query.isError) return <p role="alert" className="p-5 text-sm">No se pudo estimar el ahorro.</p>;
  const autoTriados = query.data.filter(v => !v.requires_approval && v.category !== "unknown").length;
  const horas = ((autoTriados * MIN_POR_FALLO) / 60).toFixed(1);
  return (
    <section className="space-y-3 border-l-2 border-[#b8cafa] px-5 py-3">
      <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[.13em] text-primary">Ahorro estimado</h2>
      <p className="font-display text-5xl font-semibold leading-none tracking-tight">{horas} h</p>
      <p className="text-sm">{autoTriados} {autoTriados === 1 ? "fallo clasificado" : "fallos clasificados"} sin intervención</p>
      <p className="text-xs leading-5 text-slate-600">Estimación de {MIN_POR_FALLO} min de triaje manual por fallo clasificado automáticamente.</p>
    </section>
  );
}
