"use client";

import { useLayoutEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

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
    mutationFn: () => {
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
    onSuccess: (data) => {
      setAnswer(data);
      if (data.retrieved) {
        setSources(data.retrieved);
        return;
      }
      // Compatibilidad con servidores anteriores.
      if (accessToken && activeOrgId) {
        searchKnowledge(accessToken, {
          org_id: activeOrgId, query: question, ...projectParam(activeProject),
        })
          .then(setSources)
          .catch(() => {
            // Las fuentes son opcionales, pero su fallo se dice: no es «no hay nada».
            setSourcesFailed(true);
          });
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
          <p className="text-sm text-zinc-500">Base de conocimiento institucional del equipo de QA.</p>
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
          <p className="text-sm text-zinc-500">Base de conocimiento institucional del equipo de QA.</p>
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
        <p className="text-sm text-zinc-500">Base de conocimiento institucional del equipo de QA.</p>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="max-w-2xl">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="preguntar">Preguntar</TabsTrigger>
          <TabsTrigger value="explorar">Explorar</TabsTrigger>
          <TabsTrigger value="propuestas">
            Propuestas{nPending > 0 ? ` (${nPending})` : ""}
          </TabsTrigger>
          <TabsTrigger value="capturar">Capturar</TabsTrigger>
          <TabsTrigger value="revision">Revisión</TabsTrigger>
        </TabsList>

        <TabsContent value="revision" className="mt-4">
          <KnowledgeInsights orgId={activeOrgId} project={activeProject} />
        </TabsContent>

        <TabsContent value="capturar" className="mt-4 space-y-6">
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

        <TabsContent value="explorar" className="mt-4">
          {/* Hojeo + curación: explorar, editar, obsoletar, borrar */}
          <KnowledgeBrowser orgId={activeOrgId} activeProject={activeProject} />
        </TabsContent>

        <TabsContent value="propuestas" className="mt-4">
          {/* Proposals tray — IA propone / humano aprueba */}
          <KnowledgeProposalsPanel orgId={activeOrgId} activeProject={activeProject} />
        </TabsContent>

        <TabsContent value="preguntar" className="mt-4">
      {/* Ask / Search zone */}
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="text-base">Preguntar a la base de conocimiento</CardTitle>
          <p className="text-sm text-zinc-500">
            Responde usando únicamente la memoria de tu organización y cita de dónde
            sale cada dato. Si la memoria no lo sabe, te lo dirá.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            <Input
              placeholder="¿Qué quieres saber? p.ej. ¿Cómo gestionamos errores de pago?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && question.trim()) {
                  e.preventDefault();
                  askMutation.mutate();
                }
              }}
            />
            <Button
              onClick={() => askMutation.mutate()}
              disabled={askMutation.isPending || !question.trim()}
            >
              {askMutation.isPending ? "Consultando…" : "Preguntar"}
            </Button>
          </div>

          {answer && (
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-sm font-medium text-zinc-800">Respuesta</p>
              <p className="text-sm text-zinc-700">{answer.answer}</p>

              {answer.citations.length === 0 && sources.length === 0 && (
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
        </CardContent>
      </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
