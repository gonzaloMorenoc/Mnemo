// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "tok" }),
}));

const mockActiveOrg: { value: string; isLoading: boolean } = { value: "o1", isLoading: false };

vi.mock("@/components/providers/org-provider", () => ({
  useActiveOrg: () => ({
    activeOrgId: mockActiveOrg.value,
    isLoading: mockActiveOrg.isLoading,
    orgs: mockActiveOrg.value
      ? [{ id: "o1", name: "Test Org", join_code: "ABC", role: "owner", created_at: null }]
      : [],
    setActiveOrgId: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const mockProject = { value: "" };
vi.mock("@/components/providers/project-provider", () => ({
  useActiveProject: () => ({ projects: [], activeProject: mockProject.value, setActiveProject: vi.fn() }),
  projectParam: (p: string) => (p ? { project: p } : {}),
}));

vi.mock("@/lib/api/endpoints", () => ({
  createKnowledge: vi.fn(),
  askKnowledge: vi.fn(),
  searchKnowledge: vi.fn(),
}));

import { createKnowledge, askKnowledge, searchKnowledge } from "@/lib/api/endpoints";
import { toast } from "sonner";
import KnowledgePage from "@/app/app/knowledge/page";

afterEach(() => {
  mockProject.value = "";
  vi.clearAllMocks();
  cleanup();
  mockActiveOrg.value = "o1";
  mockActiveOrg.isLoading = false;
});

function renderWithClient(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("KnowledgePage", () => {
  it("llama a createKnowledge al enviar el formulario de captura", async () => {
    (createKnowledge as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "k1",
      kind: "leccion",
      title: "Evitar N+1",
      tags: [],
      confidence: "high",
      created_at: "2024-01-01T00:00:00Z",
    });

    renderWithClient(<KnowledgePage />);

    // La captura vive ahora en su tab (el por defecto es "Preguntar").
    // Radix Tabs activa con mousedown, no con click.
    const capturarTab = screen.getByRole("tab", { name: /Capturar/i });
    fireEvent.mouseDown(capturarTab);
    fireEvent.click(capturarTab);

    // Fill in the required title field
    const titleInput = await screen.findByLabelText(/título/i);
    fireEvent.change(titleInput, { target: { value: "Evitar N+1" } });

    // Submit the form
    const submitButton = screen.getByRole("button", { name: /guardar conocimiento/i });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(createKnowledge).toHaveBeenCalledWith("tok", expect.objectContaining({
        org_id: "o1",
        title: "Evitar N+1",
      }));
    });

    expect(toast.success).toHaveBeenCalledWith("Conocimiento capturado.");
  });

  it("llama a askKnowledge y renderiza la respuesta con citas", async () => {
    (askKnowledge as ReturnType<typeof vi.fn>).mockResolvedValue({
      answer: "Los pagos deben usar idempotency keys.",
      citations: ["k12", "k7"],
      sources: [
        { id: "k12", type: "knowledge", title: "Regla #12: idempotency en pagos" },
        { id: "k7", type: "knowledge", title: "Lección: doble cobro 2023" },
      ],
    });
    (searchKnowledge as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    renderWithClient(<KnowledgePage />);

    const questionInput = screen.getByPlaceholderText(/qué quieres saber/i);
    fireEvent.change(questionInput, { target: { value: "¿Cómo gestionar pagos?" } });

    const askButton = screen.getByRole("button", { name: /preguntar/i });
    fireEvent.click(askButton);

    await waitFor(() => {
      expect(askKnowledge).toHaveBeenCalledWith("tok", {
        org_id: "o1",
        question: "¿Cómo gestionar pagos?",
      });
    });

    expect(await screen.findByText("Los pagos deben usar idempotency keys.")).toBeInTheDocument();
    expect(screen.getByText("Respuesta")).toBeInTheDocument();
    fireEvent.change(questionInput, { target: { value: "Otra pregunta" } });
    expect(screen.getByText("Pregunta enviada · ¿Cómo gestionar pagos?")).toBeInTheDocument();
    // Las citas se pintan por su título, no por su id.
    expect(screen.getByText("Regla #12: idempotency en pagos")).toBeInTheDocument();
    expect(screen.queryByText(/k12/)).not.toBeInTheDocument();
    expect(screen.getByText("Lección: doble cobro 2023")).toBeInTheDocument();
  });

  it("una búsqueda de fuentes fallida no deja a la vista las de la pregunta anterior", async () => {
    (askKnowledge as ReturnType<typeof vi.fn>).mockResolvedValue({ answer: "R", citations: [], sources: [] });
    (searchKnowledge as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ id: "s1", type: "knowledge", title: "Fuente vieja", content: "x" }])
      .mockRejectedValueOnce(new Error("504"));

    renderWithClient(<KnowledgePage />);
    const input = screen.getByPlaceholderText(/qué quieres saber/i);

    fireEvent.change(input, { target: { value: "primera" } });
    fireEvent.click(screen.getByRole("button", { name: /preguntar/i }));
    expect(await screen.findByText("Fuente vieja")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "segunda" } });
    fireEvent.click(screen.getByRole("button", { name: /preguntar/i }));
    expect(await screen.findByText(/No se pudieron cargar los resultados relacionados/)).toBeInTheDocument();
    expect(screen.queryByText("Fuente vieja")).not.toBeInTheDocument();
  });

  it("llama a toast.error si askKnowledge falla, sin romper la página", async () => {
    (askKnowledge as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("Error de red"));

    renderWithClient(<KnowledgePage />);

    const questionInput = screen.getByPlaceholderText(/qué quieres saber/i);
    fireEvent.change(questionInput, { target: { value: "pregunta fallida" } });

    const askButton = screen.getByRole("button", { name: /preguntar/i });
    fireEvent.click(askButton);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Error de red");
    });

    // Page is still rendered — form is still visible
    expect(screen.getByRole("button", { name: /preguntar/i })).toBeInTheDocument();
  });

  it("deja editar un ejemplo y evita duplicar una consulta pendiente al pulsar Intro", async () => {
    (askKnowledge as ReturnType<typeof vi.fn>).mockReturnValueOnce(new Promise(() => {}));
    renderWithClient(<KnowledgePage />);
    const field = screen.getByLabelText("Pregunta a la memoria del equipo");
    fireEvent.click(screen.getByRole("button", { name: /Qué fallos han vuelto/ }));
    expect(field).toHaveFocus();
    expect(field).toHaveValue("¿Qué fallos han vuelto a aparecer y cómo se resolvieron?");
    expect(askKnowledge).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "Enter" });
    await screen.findByText("Consultando…");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(askKnowledge).toHaveBeenCalledTimes(1);
  });

  // I2: while loading, should NOT show "Selecciona organización"
  it("I2 — no muestra empty state de org mientras isLoading=true", () => {
    mockActiveOrg.value = "";
    mockActiveOrg.isLoading = true;

    renderWithClient(<KnowledgePage />);

    expect(screen.queryByText(/selecciona una organización para ver y capturar conocimiento/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("knowledge-loading-skeleton")).toBeInTheDocument();
  });
});


describe("KnowledgePage con proyecto activo", () => {
  it("pregunta y busca fuentes filtrando por el proyecto activo", async () => {
    mockProject.value = "checkout-suite";
    (askKnowledge as ReturnType<typeof vi.fn>).mockResolvedValue({ answer: "ok", citations: [], sources: [] });
    (searchKnowledge as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderWithClient(<KnowledgePage />);
    fireEvent.change(screen.getByPlaceholderText(/qué quieres saber/i), { target: { value: "¿pagos?" } });
    fireEvent.click(screen.getByRole("button", { name: /preguntar/i }));
    await waitFor(() => expect(askKnowledge).toHaveBeenCalledWith("tok", {
      org_id: "o1", question: "¿pagos?", project: "checkout-suite" }));
    await waitFor(() => expect(searchKnowledge).toHaveBeenCalledWith("tok", {
      org_id: "o1", query: "¿pagos?", project: "checkout-suite" }));
  });
});
