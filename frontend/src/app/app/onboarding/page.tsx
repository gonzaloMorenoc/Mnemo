"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowUpRight, Check } from "lucide-react";
import { Practice } from "./Practice";
import { CitedSources } from "@/components/knowledge/CitedSources";
import { useAuth } from "@/components/providers/auth-provider";
import { useActiveOrg } from "@/components/providers/org-provider";
import { projectParam, useActiveProject } from "@/components/providers/project-provider";
import { domainSummary, learningPath, askKnowledge, listKnowledge } from "@/lib/api/endpoints";
import type { DomainSummary } from "@/lib/api/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const sections: [keyof DomainSummary, string][] = [
  ["rules", "Reglas de negocio"], ["systems", "Sistemas"], ["existing_tests", "Pruebas existentes"],
  ["historical_bugs", "Fallos anteriores"], ["risks", "Riesgos"], ["citations", "Fuentes citadas"],
];
const heading = "font-display text-[27px] font-semibold leading-tight tracking-tight";
const caption = "font-mono text-[11px] font-semibold uppercase tracking-[.13em] text-primary";
const onError = (err: Error) => toast.error(err.message);

function Notes({ label, lines }: { label: string; lines: string[] }) {
  if (!lines.length) return null;
  return <section className="space-y-2 border-t py-4">
    <h3 className="text-sm font-bold">{label}</h3>
    <ul className="space-y-1 text-sm leading-6 text-slate-700">
      {lines.map((line, i) => <li key={i}>· {line}</li>)}
    </ul>
  </section>;
}

export default function OnboardingPage() {
  const { activeOrgId, isLoading } = useActiveOrg();
  const { activeProject, loading } = useActiveProject();
  const { user, accessToken } = useAuth();
  return <div className="space-y-7 [overflow-wrap:anywhere]">
    <header>
      <h1 className="text-2xl">Onboarding</h1>
      <p className="text-sm text-slate-600">Conoce las reglas, las pruebas y los fallos anteriores antes de tu primera entrega.</p>
    </header>
    {isLoading || loading ? <Skeleton className="h-52" data-testid="onboarding-loading-skeleton" />
      : !activeOrgId ? <div className="space-y-3">
        <p>Selecciona una organización para comenzar el onboarding.</p>
        <Link className="text-sm font-bold text-primary" href="/app/org">Ir a Organización</Link>
      </div>
      : accessToken && <div key={JSON.stringify([activeOrgId, activeProject, user?.id])} className="space-y-9">
          {activeProject && user && <Practice token={accessToken} org={activeOrgId} project={activeProject} userId={user.id} />}
          {!activeProject && <p className="text-sm text-slate-600">Elige un proyecto en la cabecera para abrir tu itinerario de práctica.</p>}
          <ScopedOnboarding token={accessToken} org={activeOrgId} project={activeProject} />
        </div>}
  </div>;
}

function ScopedOnboarding({ token, org, project }: { token: string; org: string; project: string }) {
  const { user } = useAuth();
  const [topic, setTopic] = useState("");
  const [question, setQuestion] = useState("");
  const scope = { org_id: org, ...projectParam(project) };
  // Las variables de la petición identifican la respuesta incluso si cambia el campo mientras se genera.
  const summary = useMutation({ mutationFn: (topic: string) => domainSummary(token, { ...scope, topic }), onError });
  const path = useMutation({ mutationFn: (topic: string) => learningPath(token, { ...scope, topic }), onError });
  const ask = useMutation({ mutationFn: (question: string) => askKnowledge(token, { ...scope, question }), onError });
  const topics = useQuery({
    queryKey: ["onboarding-domains", org, project, user?.id],
    queryFn: () => listKnowledge(token, org, projectParam(project)),
  });
  const domains = Array.from(new Set((topics.data ?? []).map(i => i.domain?.trim())
    .filter((d): d is string => !!d))).sort((a, b) => a.localeCompare(b, "es"));
  const area = topic.trim();

  return <div className="grid items-start gap-9 lg:grid-cols-[minmax(0,1.8fr)_minmax(265px,1fr)]">
    <div className="min-w-0 space-y-7">
      <form className="space-y-5 rounded-xl border border-[#d1dfff] bg-[#e9efff] p-5 sm:p-7"
        onSubmit={e => { e.preventDefault(); if (area && !summary.isPending) summary.mutate(area); }}>
        <div>
          <p className={caption}>{project || "Toda la organización"}</p>
          <label htmlFor="topic" className={heading + " mt-3 block"}>¿Sobre qué área quieres aprender?</label>
        </div>
        <Input id="topic" value={topic} onChange={e => setTopic(e.target.value)}
          placeholder="p.ej. pagos o autenticación" className="h-12 rounded-lg border-blue-200 text-base" />
        {topics.isError ? <p role="alert" className="text-sm">No se pudieron cargar los dominios.{" "}
          <button type="button" className="font-bold text-primary" onClick={() => topics.refetch()}>Reintentar</button></p>
          : domains.length > 0 ? <div className="flex max-h-40 flex-wrap gap-2 overflow-auto" role="group" aria-label="Dominios disponibles">
            {domains.map(d => <button key={d} type="button" aria-pressed={d === area} onClick={() => setTopic(d)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#bbcaf5] bg-white/70 px-3 py-1 text-sm font-semibold text-primary hover:border-primary aria-pressed:border-primary">
              {d === area && <Check size={14} aria-hidden />}{d}
            </button>)}
          </div>
          : topics.isSuccess && <p className="text-sm text-slate-700">Aún no hay dominios identificados.{" "}
            <Link href="/app/knowledge?tab=capturar" className="font-semibold text-primary underline">Documentar un área</Link></p>}
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-lg" type="submit" disabled={!area || summary.isPending}>
            {summary.isPending ? "Analizando…" : "¿Qué sabe el proyecto?"}
          </Button>
          <Button variant="outline" type="button" className="rounded-lg" onClick={() => path.mutate(area)}
            disabled={!area || path.isPending}>{path.isPending ? "Generando ruta…" : "Ruta de aprendizaje"}</Button>
        </div>
        <p className="text-xs leading-5 text-slate-600">La IA utiliza la memoria del equipo. Comprueba las fuentes antes de tomar decisiones.</p>
      </form>
      <div aria-live="polite" className="space-y-6">
        {summary.error && <p role="alert">{summary.error.message}</p>}
        {summary.data && <section>
          <h2 className={heading + " mb-4"}>Resumen del dominio · {summary.variables}</h2>
          {sections.every(([field]) => !summary.data[field].length) && <p>Sin información para este tema.</p>}
          {sections.map(([key, label]) => <Notes key={key} label={label} lines={summary.data[key]} />)}
        </section>}
        {path.error && <p role="alert">{path.error.message}</p>}
        {path.data && <section>
          <h2 className={heading + " mb-4"}>Ruta de aprendizaje · {path.variables}</h2>
          {!path.data.days.length && <p>Sin actividades para este tema.</p>}
          {path.data.days.map(day => <Notes key={day.day} label={`Día ${day.day}`} lines={day.items} />)}
          <Notes label="Fuentes citadas" lines={path.data.citations} />
        </section>}
      </div>
    </div>
    <aside className="space-y-6">
      <form className="space-y-4 border-t pt-5" onSubmit={e => {
        e.preventDefault();
        if (!ask.isPending && question.trim()) ask.mutate(question.trim());
      }}>
        <label className={heading + " block"} htmlFor="ask">Preguntar a la memoria</label>
        <textarea id="ask" className="w-full rounded-lg border border-slate-300 bg-white p-3 text-base leading-6 placeholder:text-slate-500 sm:text-sm"
          placeholder="¿Cómo funciona el flujo de checkout?" rows={3}
          value={question} onChange={e => setQuestion(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }} />
        <Button type="submit" variant="outline" className="rounded-lg" disabled={ask.isPending || !question.trim()}>
          {ask.isPending ? "Consultando…" : "Preguntar"}
        </Button>
      </form>
      {ask.error && <p role="alert">{ask.error.message}</p>}
      {ask.data && <section className="space-y-3 text-sm leading-6" aria-live="polite">
        <h2 className="font-bold">{ask.variables}</h2>
        <p className="whitespace-pre-wrap">{ask.data.answer}</p>
        <CitedSources citations={ask.data.citations} sources={ask.data.sources} />
      </section>}
      <div className="space-y-3 border-t pt-5">
        <p className={caption}>Practica el relevo</p>
        <p className="text-sm leading-6 text-slate-600">Pon a prueba lo aprendido con una tarea real del proyecto y anota dónde necesitas ayuda.</p>
        <Link href="/app/brain#relevo" className="inline-flex items-center gap-1 text-sm font-bold text-primary">Abrir el simulador <ArrowUpRight size={16} aria-hidden /></Link>
      </div>
    </aside>
  </div>;
}
