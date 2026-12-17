// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// ─── mocks ────────────────────────────────────────────────────────────────────

vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "tok" }),
}));

const mockActiveOrg: { value: string | null; isLoading: boolean } = {
  value: "o1",
  isLoading: false,
};

vi.mock("@/components/providers/org-provider", () => ({
  useActiveOrg: () => ({
    activeOrgId: mockActiveOrg.value,
    isLoading: mockActiveOrg.isLoading,
  }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// react-flow is heavy and jsdom can't render it — stub with a minimal div
vi.mock("@/components/graph/knowledge-graph-view", () => ({
  KnowledgeGraphView: ({ graph }: { graph: { nodes: unknown[] } }) => (
    <div data-testid="knowledge-graph-view">
      nodes:{graph.nodes.length}
    </div>
  ),
}));

vi.mock("@/lib/api/endpoints", () => ({
  getGraph: vi.fn(),
  getGaps: vi.fn(),
  getKnowledgeItem: vi.fn(),
  generatePlaywrightTest: vi.fn(),
  openAutomationPr: vi.fn(),
}));

import { getGraph, getGaps, getKnowledgeItem, generatePlaywrightTest } from "@/lib/api/endpoints";
import { toast } from "sonner";
import GraphPage from "@/app/app/graph/page";

// ─── helpers ──────────────────────────────────────────────────────────────────

afterEach(() => {
  vi.clearAllMocks();
  cleanup();
  mockActiveOrg.value = "o1";
  mockActiveOrg.isLoading = false;
});

function renderWithClient(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

// ─── fixtures ─────────────────────────────────────────────────────────────────

const MOCK_GRAPH = {
  nodes: [
    { id: "n1", type: "knowledge" as const, label: "Regla de pago", kind: "regla_negocio" },
    { id: "n2", type: "domain" as const, label: "Pagos" },
  ],
  edges: [{ source: "n1", target: "n2", relation: "pertenece" as const }],
};

const MOCK_GAPS = [
  {
    kind: "knowledge",
    title: "Sin cobertura en flujo de reembolso",
    severity: "alta" as const,
    affected: ["pagos", "reembolso"],
    recommendation: "Documentar el flujo de reembolso con al menos 3 reglas",
  },
  {
    kind: "knowledge",
    title: "Gap en autenticación",
    severity: "media" as const,
    affected: ["auth"],
    recommendation: "Agregar regla sobre expiración de tokens",
  },
  {
    kind: "defect",
    title: "Defecto menor en logs",
    severity: "baja" as const,
    affected: ["logs"],
    recommendation: "Revisar formato de logs de error",
  },
];

// ─── tests ────────────────────────────────────────────────────────────────────

describe("GraphPage — renderiza grafo y panel de gaps", () => {
  it("llama a getGraph y getGaps con el org_id correcto", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GAPS);

    renderWithClient(<GraphPage />);

    await waitFor(() => {
      expect(getGraph).toHaveBeenCalledWith("tok", { org_id: "o1" });
      expect(getGaps).toHaveBeenCalledWith("tok", { org_id: "o1" });
    });
  });

  it("renderiza el contenedor del grafo (KnowledgeGraphView)", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GAPS);

    renderWithClient(<GraphPage />);

    const view = await screen.findByTestId("knowledge-graph-view");
    expect(view).toBeInTheDocument();
  });

  it("renderiza el título de un gap con su badge de severidad", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GAPS);

    renderWithClient(<GraphPage />);

    expect(
      await screen.findByText("Sin cobertura en flujo de reembolso"),
    ).toBeInTheDocument();

    expect(screen.getByTestId("gap-severity-alta")).toBeInTheDocument();
  });

  it("muestra la recomendación del gap", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GAPS);

    renderWithClient(<GraphPage />);

    expect(
      await screen.findByText(
        "Documentar el flujo de reembolso con al menos 3 reglas",
      ),
    ).toBeInTheDocument();
  });
});

describe("GraphPage — ordena gaps por severidad alta→media→baja", () => {
  it("lista alta antes que media antes que baja", async () => {
    // Provide gaps in reverse order to prove sorting
    const reversed = [...MOCK_GAPS].reverse();
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue(reversed);

    renderWithClient(<GraphPage />);

    const allBadges = await screen.findAllByTestId(/^gap-severity-/);
    // textContent now includes icon + label; check the text label portion is present
    const labels = allBadges.map((el) => el.textContent?.replace(/[▲◆▼]/g, "").trim());
    expect(labels).toEqual(["Alta", "Media", "Baja"]);
  });
});

describe("GraphPage — empty state sin organización", () => {
  it("muestra mensaje de selecciona organización cuando no hay activeOrgId", () => {
    mockActiveOrg.value = null;

    renderWithClient(<GraphPage />);

    expect(
      screen.getByText(/selecciona una organización para ver el grafo de conocimiento/i),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("knowledge-graph-view")).not.toBeInTheDocument();
  });

  it("no muestra empty state mientras isLoading=true", () => {
    mockActiveOrg.value = null;
    mockActiveOrg.isLoading = true;

    renderWithClient(<GraphPage />);

    expect(
      screen.queryByText(/selecciona una organización/i),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("graph-loading-skeleton")).toBeInTheDocument();
  });
});

describe("GraphPage — grafo vacío", () => {
  it("muestra 'Aún no hay conocimiento suficiente' cuando el grafo no tiene nodos", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue({ nodes: [], edges: [] });
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    renderWithClient(<GraphPage />);

    expect(
      await screen.findByText(/aún no hay conocimiento suficiente/i),
    ).toBeInTheDocument();
  });

  it("muestra un enlace a /app/knowledge en el empty-state del grafo", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue({ nodes: [], edges: [] });
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    renderWithClient(<GraphPage />);

    // Wait for the empty state text to appear first
    await screen.findByText(/aún no hay conocimiento suficiente/i);

    const link = screen.getByRole("link", { name: /conocimiento/i });
    // Deep-link a la pestaña Capturar (la acción que puebla el grafo)
    expect(link).toHaveAttribute("href", "/app/knowledge?tab=capturar");
  });
});

describe("GraphPage — label legible del tipo de gap (GAP_KIND_LABEL)", () => {
  it('muestra "Regla sin test" para kind=regla_sin_test', async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        kind: "regla_sin_test",
        severity: "alta" as const,
        title: "Regla sin cobertura",
        recommendation: "Añade un test para esta regla",
        affected: ["k1"],
      },
    ]);

    renderWithClient(<GraphPage />);

    const label = await screen.findByTestId("gap-kind-regla_sin_test");
    expect(label).toHaveTextContent("Regla sin test");
  });

  it('muestra "Repo sin indexar" para kind=repo_no_indexado', async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        kind: "repo_no_indexado",
        severity: "media" as const,
        title: "Repositorio sin indexar",
        recommendation: "Indexa el repositorio",
        affected: ["repo-x"],
      },
    ]);

    renderWithClient(<GraphPage />);

    const label = await screen.findByTestId("gap-kind-repo_no_indexado");
    expect(label).toHaveTextContent("Repo sin indexar");
  });

  it("muestra el kind raw para kinds desconocidos (fallback)", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        kind: "unknown_kind_xyz",
        severity: "baja" as const,
        title: "Gap desconocido",
        recommendation: "Revisar",
        affected: [],
      },
    ]);

    renderWithClient(<GraphPage />);

    const label = await screen.findByTestId("gap-kind-unknown_kind_xyz");
    expect(label).toHaveTextContent("unknown_kind_xyz");
  });
});

describe("GraphPage — a11y: panel de gaps como lista semántica y severidad con texto", () => {
  it("el panel de gaps usa un <ul> con aria-label='Gaps de cobertura'", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GAPS);

    renderWithClient(<GraphPage />);

    // Wait for gaps to appear
    await screen.findByText("Sin cobertura en flujo de reembolso");

    const list = document.querySelector('ul[aria-label="Gaps de cobertura"]');
    expect(list).not.toBeNull();
  });

  it("la severidad 'alta' muestra texto visible además del color", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        kind: "knowledge",
        title: "Gap alta",
        severity: "alta" as const,
        affected: ["x"],
        recommendation: "Rec alta",
      },
    ]);

    renderWithClient(<GraphPage />);

    // The severity badge must contain text, not only rely on color
    const badge = await screen.findByTestId("gap-severity-alta");
    expect(badge.textContent).toBeTruthy();
    // Should contain an accessible text label (not empty)
    expect(badge.textContent!.trim()).not.toBe("");
  });

  it("la severidad muestra un icono (span con aria-hidden) además del texto", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        kind: "knowledge",
        title: "Gap media",
        severity: "media" as const,
        affected: ["y"],
        recommendation: "Rec media",
      },
    ]);

    renderWithClient(<GraphPage />);

    const badge = await screen.findByTestId("gap-severity-media");
    // Icon element should exist inside the badge
    const icon = badge.querySelector('[aria-hidden="true"]');
    expect(icon).not.toBeNull();
  });
});

describe("GraphPage — degradación ante errores de query", () => {
  it("llama a toast.error cuando getGraph rechaza y la página no se rompe", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("Error al cargar el grafo"),
    );
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    renderWithClient(<GraphPage />);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Error al cargar el grafo");
    });

    // Page still renders — no crash
    expect(screen.getByText("Grafo de conocimiento")).toBeInTheDocument();
    // Un error NO es «no hay conocimiento»: no se manda al usuario a capturar lo que ya tiene.
    expect(await screen.findByText("No se pudo cargar el grafo.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
    expect(screen.queryByText("Aún no hay conocimiento suficiente")).not.toBeInTheDocument();
  });

  it("si solo fallan las recomendaciones de la IA, no hay toast: los huecos ya están", async () => {
    // Con el LLM caído, la versión con recomendaciones falla pero la rápida (sin IA)
    // llega: avisar de un error en cada visita sería ruido.
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockImplementation(
      (_t: string, opts: { recommendations?: boolean }) =>
        opts.recommendations === false
          ? Promise.resolve(MOCK_GAPS)
          : Promise.reject(new Error("LLM caído")),
    );
    renderWithClient(<GraphPage />);
    expect(await screen.findByText(MOCK_GAPS[0].title)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("llama a toast.error cuando getGaps rechaza y la página no se rompe", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("Error al cargar los gaps"),
    );

    renderWithClient(<GraphPage />);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Error al cargar los gaps");
    });
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo comprobar la cobertura");
    expect(screen.queryByText(/No se detectaron gaps/)).toBeNull();

    expect(screen.getByText("Grafo de conocimiento")).toBeInTheDocument();
  });
});

// ─── GapTestSection — gap regla_sin_test ─────────────────────────────────────

describe("GraphPage — GapTestSection para gap regla_sin_test", () => {
  const GAP_REGLA_SIN_TEST = {
    kind: "regla_sin_test",
    severity: "alta" as const,
    title: "Regla X",
    recommendation: "Añade un test Playwright para esta regla",
    affected: ["k1"],
  };

  const MOCK_KNOWLEDGE_ITEM = {
    id: "k1",
    title: "Regla X",
    challenge: "c",
    approach: "a",
    outcome: "o",
    kind: "regla_negocio",
    tags: [],
    confidence: "alta",
    created_at: "2024-01-01T00:00:00Z",
  };

  const MOCK_GENERATED_TEST = {
    code: "CODE",
    filename: "regla-x.spec.ts",
    notes: "",
  };

  it("muestra el botón 'Generar test' para un gap regla_sin_test con affected", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([GAP_REGLA_SIN_TEST]);

    renderWithClient(<GraphPage />);

    expect(await screen.findByTestId("gap-generate-k1")).toBeInTheDocument();
  });

  it("NO muestra el botón 'Generar test' para gaps de otro kind", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        kind: "repo_no_indexado",
        severity: "media" as const,
        title: "Repo sin indexar",
        recommendation: "Indexa el repositorio",
        affected: ["repo-x"],
      },
    ]);

    renderWithClient(<GraphPage />);

    // Wait for gaps to load
    await screen.findByTestId("gap-kind-repo_no_indexado");
    expect(screen.queryByText("Generar test")).not.toBeInTheDocument();
  });

  it("al pulsar 'Generar test': llama getKnowledgeItem, luego generatePlaywrightTest y muestra CODE en <pre>", async () => {
    (getGraph as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GRAPH);
    (getGaps as ReturnType<typeof vi.fn>).mockResolvedValue([GAP_REGLA_SIN_TEST]);
    (getKnowledgeItem as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_KNOWLEDGE_ITEM);
    (generatePlaywrightTest as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GENERATED_TEST);

    renderWithClient(<GraphPage />);

    const btn = await screen.findByTestId("gap-generate-k1");
    fireEvent.click(btn);

    await waitFor(() => {
      expect(getKnowledgeItem).toHaveBeenCalledWith("tok", { org_id: "o1", id: "k1" });
    });

    await waitFor(() => {
      expect(generatePlaywrightTest).toHaveBeenCalledWith(
        "tok",
        expect.objectContaining({
          case: { title: "Regla X", steps: ["c", "a", "o"] },
          org_id: "o1",
        }),
      );
    });

    expect(await screen.findByText("CODE")).toBeInTheDocument();
  });
});
