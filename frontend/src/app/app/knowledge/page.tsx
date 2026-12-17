"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowUpLeft } from "lucide-react";

import { useAuth } from "@/components/providers/auth-provider";
import { useActiveOrg } from "@/components/providers/org-provider";
import { projectParam, useActiveProject } from "@/components/providers/project-provider";
import {
  createKnowledge,
  askKnowledge,
  searchKnowledge,
  listKnowledgeProposals,
} from "@/lib/api/endpoints";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { KnowledgeAnswer, KnowledgeSource } from "@/lib/api/types";
import { KnowledgeInsights } from "@/components/knowledge/KnowledgeInsights";
import { KnowledgeBrowser } from "@/components/knowledge/KnowledgeBrowser";
import { KnowledgeImportPanel } from "@/components/knowledge/KnowledgeImportPanel";
import { KnowledgeProposalsPanel } from "@/components/knowledge/KnowledgeProposalsPanel";
import { Badge } from "@/components/ui/badge";
import { CitedSources } from "@/components/knowledge/CitedSources";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  KIND_HINT,
  KIND_OPTIONS,
  looksLikePersonalEmail,
  type KindValue,
} from "@/lib/kinds";

const EMPTY_FORM = {
  kind: "regla_negocio" as KindValue,
  title: "",
  challenge: "",
  approach: "",
  outcome: "",
  domain: "",
  project: "",
  tags: "",
};

const EXAMPLES = [
  "¿Cómo compruebo que el entorno está preparado para las pruebas?",
  "¿Qué fallos han vuelto a aparecer y cómo se resolvieron?",
  "¿Qué reglas de negocio debo revisar antes de la entrega?",
];
const TAB_VALUES = new Set(["preguntar", "explorar", "propuestas", "capturar", "revision"]);

export default function KnowledgePage() {
  const { activeOrgId } = useActiveOrg();
  const { activeProject } = useActiveProject();
  return <ScopedKnowledge key={JSON.stringify([activeOrgId, activeProject])} />;
}

function ScopedKnowledge() {
  const { accessToken } = useAuth();
  const { activeOrgId, isLoading } = useActiveOrg();
  const { activeProject } = useActiveProject();

  // Deep-link a un tab (?tab=explorar) — enlaces cruzados desde otras vistas.
  // useLayoutEffect: corre ANTES del pintado → sin flash del tab por defecto.
  // (window.location en vez de useSearchParams para no forzar Suspense.)
  const [tab, setTab] = useState("preguntar");
  useLayoutEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t && TAB_VALUES.has(t)) setTab(t);
  }, []);

  // Capture form state
  const [form, setForm] = useState({ ...EMPTY_FORM, project: activeProject });

  // Ask/Search state
  const field = useRef<HTMLTextAreaElement>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<KnowledgeAnswer | null>(null);
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [sourcesFailed, setSourcesFailed] = useState(false);

  const captureMutation = useMutation({
    mutationFn: () => {
      if (!accessToken) throw new Error("Sin sesión");
      const tags = form.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      return createKnowledge(accessToken, {
        org_id: activeOrgId,
        kind: form.kind,
        title: form.title,
        ...(form.challenge ? { challenge: form.challenge } : {}),
        ...(form.approach ? { approach: form.approach } : {}),
        ...(form.outcome ? { outcome: form.outcome } : {}),
        ...(form.domain ? { domain: form.domain } : {}),
        ...(form.project.trim() ? { project: form.project.trim() } : {}),
        tags,
      });
    },
    onSuccess: () => {
      toast.success("Conocimiento capturado.");
      setForm({ ...EMPTY_FORM, project: activeProject });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // Contador de propuestas pendientes para el tab (misma queryKey que el panel →
  // caché compartida, sin petición extra al abrir el tab).
  const proposalsCount = useQuery({
    queryKey: ["knowledge-proposals", activeOrgId],
    queryFn: () => listKnowledgeProposals(accessToken!, activeOrgId),
    enabled: Boolean(accessToken && activeOrgId),
  });
  const nPending = proposalsCount.data?.filter((p) => !activeProject || p.project === activeProject).length ?? 0;

  const askMutation = useMutation({
    mutationFn: (question: string) => {
      if (!accessToken) throw new Error("Sin sesión");
      return askKnowledge(accessToken, { org_id: activeOrgId, question, ...projectParam(activeProject) });
    },
    // Cada pregunta empieza limpia: las fuentes de la anterior no pueden quedarse
    // a la vista como si respondieran a esta.
    onMutate: () => {
      setAnswer(null);
      setSources([]);
      setSourcesFailed(false);
    },
    onSuccess: async (data, asked) => {
      setAnswer(data);
      if (data.retrieved) {
        setSources(data.retrieved);
        return;
      }
      // Compatibilidad con servidores anteriores.
      if (accessToken && activeOrgId) {
        try {
          const related = await searchKnowledge(accessToken, {
            org_id: activeOrgId, query: asked, ...projectParam(activeProject),
          });
          setSources(related);
        } catch {
          setSourcesFailed(true);
        }
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function handleFormChange(
    field: keyof typeof EMPTY_FORM,
    value: string,
  ) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  if (isLoading) {
    return (
      <div className="space-y-6" data-testid="knowledge-loading-skeleton">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Conocimiento</h1>
          <p className="text-sm text-zinc-500">Consulta lo que aprendió el equipo y documenta las decisiones que siguen vigentes.</p>
        </div>
        <Skeleton className="h-40 max-w-xl rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (!activeOrgId && !isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Conocimiento</h1>
          <p className="text-sm text-zinc-500">Consulta lo que aprendió el equipo y documenta las decisiones que siguen vigentes.</p>
        </div>
        <Card className="max-w-xl p-5">
          <p className="text-sm text-zinc-500">Selecciona una organización para ver y capturar conocimiento.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Conocimiento</h1>
        <p className="text-sm text-zinc-500">Consulta lo que aprendió el equipo y documenta las decisiones que siguen vigentes.</p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList aria-label="Conocimiento">
          <TabsTrigger value="preguntar">Preguntar</TabsTrigger>
          <TabsTrigger value="explorar">Explorar</TabsTrigger>
          <TabsTrigger value="propuestas">
            Propuestas{nPending > 0 ? ` (${nPending})` : ""}
          </TabsTrigger>
          <TabsTrigger value="capturar">Capturar</TabsTrigger>
          <TabsTrigger value="revision">Revisión</TabsTrigger>
        </TabsList>

        <TabsContent value="revision" className="mt-4 max-w-2xl">
          <KnowledgeInsights orgId={activeOrgId} project={activeProject} />
        </TabsContent>

        <TabsContent value="capturar" className="mt-4 max-w-2xl space-y-6">
      {/* Importar desde Jira: puebla la bandeja de propuestas (curación) */}
      <KnowledgeImportPanel orgId={activeOrgId} activeProject={activeProject} />
      {/* Capture zone */}
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="text-base">Capturar conocimiento</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              captureMutation.mutate();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="flex items-center gap-1">
                  <Label htmlFor="kind">Tipo</Label>
                  <InfoTooltip term="tipo_conocimiento" />
                </span>
                <Select value={form.kind} onValueChange={(v) => handleFormChange("kind", v)}>
                  <SelectTrigger id="kind" aria-label="Tipo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {KIND_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {KIND_HINT[form.kind] && (
                  <p className="text-xs text-zinc-500">{KIND_HINT[form.kind]}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="domain">Dominio</Label>
                <Input
                  id="domain"
                  placeholder="p.ej. pagos, auth…"
                  value={form.domain}
                  onChange={(e) => handleFormChange("domain", e.target.value)}
                />
                <p className="text-xs text-zinc-500">
                  Área funcional (el grafo y el onboarding se organizan por dominio);
                  el proyecto es el cliente/encargo; las etiquetas son libres.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="project">Proyecto / cliente</Label>
                <Input
                  id="project"
                  placeholder="p.ej. checkout-suite"
                  value={form.project}
                  onChange={(e) => handleFormChange("project", e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="title">Título *</Label>
              <Input
                id="title"
                placeholder="Nombre corto del conocimiento"
                required
                value={form.title}
                onChange={(e) => handleFormChange("title", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="challenge">Reto / problema</Label>
              <Input
                id="challenge"
                placeholder="¿Qué problema o reto describe?"
                value={form.challenge}
                onChange={(e) => handleFormChange("challenge", e.target.value)}
              />
              {form.kind === "contacto" && looksLikePersonalEmail(form.challenge) && (
                // Aviso, no bloqueo: un buzón compartido es legítimo. La idea es que
                // el conocimiento sobreviva a la persona que ocupa hoy el puesto.
                <p className="text-xs text-amber-700">
                  Parece que incluye un email personal. Mejor un equipo o un canal: quien
                  ocupa el puesto cambia, el rol no.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="approach">Enfoque / solución</Label>
              <Input
                id="approach"
                placeholder="¿Cómo se abordó?"
                value={form.approach}
                onChange={(e) => handleFormChange("approach", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="outcome">Resultado</Label>
              <Input
                id="outcome"
                placeholder="¿Qué resultado se obtuvo?"
                value={form.outcome}
                onChange={(e) => handleFormChange("outcome", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tags">Etiquetas (separadas por coma)</Label>
              <Input
                id="tags"
                placeholder="p.ej. crítico, regresión, pago"
                value={form.tags}
                onChange={(e) => handleFormChange("tags", e.target.value)}
              />
            </div>

            <p className="text-sm text-zinc-600">
              {form.project.trim() ? `Destino · ${form.project.trim()}` : "Se compartirá con toda la organización."}
            </p>
            <Button type="submit" disabled={captureMutation.isPending || !form.title.trim()}>
              {captureMutation.isPending ? "Guardando…" : "Guardar conocimiento"}
            </Button>
          </form>
        </CardContent>
      </Card>

        </TabsContent>

        <TabsContent value="explorar" className="mt-4 max-w-2xl">
          {/* Hojeo + curación: explorar, editar, obsoletar, borrar */}
          <KnowledgeBrowser orgId={activeOrgId} activeProject={activeProject} />
        </TabsContent>

        <TabsContent value="propuestas" className="mt-4 max-w-2xl">
          {/* Proposals tray — IA propone / humano aprueba */}
          <KnowledgeProposalsPanel orgId={activeOrgId} activeProject={activeProject} />
        </TabsContent>

        <TabsContent value="preguntar" className="mt-7 grid items-start gap-8 [overflow-wrap:anywhere] lg:grid-cols-[minmax(0,1.9fr)_minmax(250px,1fr)] lg:gap-12">
          <div className="min-w-0 space-y-5">
            <form className="space-y-4 rounded-xl border border-[#d5e0fd] bg-[#e9efff] p-5 sm:p-7"
              onSubmit={e => {
                e.preventDefault();
                if (question.trim() && !askMutation.isPending) askMutation.mutate(question.trim());
              }}>
              <label htmlFor="question" className="block font-[family-name:var(--font-editorial)] text-[28px] font-semibold leading-tight tracking-tight">
                Pregunta a la memoria del equipo
              </label>
              <p id="question-scope" className="text-sm leading-6 text-slate-700">
                {activeProject ? `Se consultarán las fichas de ${activeProject} y las compartidas con toda la organización.`
                  : "Se consultará la memoria de todos los proyectos de la organización."}
              </p>
              <textarea ref={field} id="question" aria-describedby="question-scope" rows={3}
                className="block w-full resize-y rounded-lg border border-[#c0cdef] bg-white p-4 text-base leading-6 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-primary"
                placeholder="¿Qué quieres saber?" value={question} onChange={e => setQuestion(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }} />
              <div className="flex flex-wrap items-center justify-end gap-3">
                <span className="mr-auto max-w-[60%] text-xs text-slate-600">Revisa las fuentes de cada respuesta.</span>
                <Button type="submit" className="rounded-lg" disabled={askMutation.isPending || !question.trim()}>
                  {askMutation.isPending ? "Consultando…" : "Preguntar"}
                </Button>
              </div>
            </form>
            {askMutation.isError && <p role="alert" className="text-sm text-red-700">{askMutation.error.message}</p>}
            <div className="space-y-4" aria-live="polite">
              {answer && (
                <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                  {question.trim() !== askMutation.variables && (
                    <p className="text-sm text-zinc-600">Pregunta enviada · {askMutation.variables}</p>
                  )}
                  <p className="text-sm font-medium text-zinc-800">Respuesta</p>
                  <p className="whitespace-pre-wrap text-[15px] leading-7 text-zinc-700">{answer.answer}</p>

                  {!askMutation.isPending && !sourcesFailed && answer.citations.length === 0 && sources.length === 0 && (
                    <p className="text-xs text-zinc-500">
                      La memoria aún no tiene conocimiento sobre esto. Captúralo en la
                      pestaña «Capturar» o aprueba propuestas de la IA.
                    </p>
                  )}

                  <CitedSources citations={answer.citations} sources={answer.sources} />
                </div>
              )}

              {sourcesFailed && (
                <p role="status" className="text-xs text-zinc-500">
                  No se pudieron cargar los resultados relacionados. Vuelve a preguntar en unos segundos.
                </p>
              )}

              {sources.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-zinc-500">Resultados relacionados en la memoria</p>
                  {sources.map((src) => (
                    <div
                      key={src.id}
                      className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant={src.type === "knowledge" ? "default" : "user"}>
                          {src.type === "knowledge" ? "Conocimiento" : "Defecto"}
                        </Badge>
                        {src.confidence && (
                          <span className="flex items-center gap-1 text-xs text-zinc-500">
                            confianza: {src.confidence === "confirmado" ? "confirmada" : "inferida"}
                            <InfoTooltip term="confianza" />
                          </span>
                        )}
                      </div>
                      {src.title && (
                        <p className="mt-1 font-medium text-zinc-800">{src.title}</p>
                      )}
                      <p className="mt-0.5 text-zinc-600 line-clamp-2">{src.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <aside>
            <h2 className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[.12em] text-primary">Preguntas de ejemplo</h2>
            <ul className="divide-y border-y">
              {EXAMPLES.map(q => <li key={q}>
                <button className="flex w-full items-start justify-between gap-5 py-4 text-left text-sm font-semibold leading-6 hover:text-primary"
                  onClick={() => { setQuestion(q); field.current?.focus(); }}>
                  {q}<ArrowUpLeft className="mt-1 shrink-0 text-primary" size={16} aria-hidden />
                </button>
              </li>)}
            </ul>
          </aside>
        </TabsContent>
      </Tabs>
    </div>
  );
}
