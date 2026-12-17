// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "tok" }),
}));
vi.mock("@/lib/api/endpoints", () => ({
  listKnowledge: vi.fn(),
  listKnowledgeRevisions: vi.fn(),
  updateKnowledge: vi.fn(),
  deleteKnowledge: vi.fn(),
}));

import { KnowledgeBrowser } from "@/components/knowledge/KnowledgeBrowser";
import * as endpoints from "@/lib/api/endpoints";
import type { KnowledgeItem } from "@/lib/api/types";

const ITEM: KnowledgeItem = {
  id: "k1", kind: "leccion", title: "Timeout del PSP", challenge: "El widget tarda",
  approach: "Etiquetar como infra", outcome: undefined, domain: "checkout",
  tags: ["web"], confidence: "confirmado", created_at: "2026-07-22T00:00:00",
  status: "activo", source: "manual", project: "checkout-suite",
};

function renderBrowser() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <KnowledgeBrowser orgId="o1" />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
  cleanup();
});

describe("KnowledgeBrowser (hojeo + curación)", () => {
  it("distingue un fallo de carga de una memoria vacía y permite reintentar", async () => {
    vi.mocked(endpoints.listKnowledge).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([ITEM]);
    renderBrowser();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar las fichas");
    expect(screen.queryByText(/memoria está vacía/)).toBeNull();
    fireEvent.click(screen.getByText("Reintentar"));
    expect(await screen.findByText(ITEM.title)).toBeInTheDocument();
  });

  it("lista los items con su tipo y dominio", async () => {
    vi.mocked(endpoints.listKnowledge).mockResolvedValue([ITEM]);
    renderBrowser();
    await waitFor(() => expect(screen.getByText("Timeout del PSP")).toBeInTheDocument());
    expect(screen.getByText("Lección")).toBeInTheDocument();
    expect(endpoints.listKnowledge).toHaveBeenCalledWith("tok", "o1", {});
  });

  it("'Marcar obsoleto' hace PATCH con status=obsoleto", async () => {
    vi.mocked(endpoints.listKnowledge).mockResolvedValue([ITEM]);
    vi.mocked(endpoints.updateKnowledge).mockResolvedValue({ ...ITEM, status: "obsoleto" });
    renderBrowser();
    await screen.findByText("Timeout del PSP");
    fireEvent.click(screen.getByRole("button", { name: /Marcar obsoleto/i }));
    await waitFor(() =>
      expect(endpoints.updateKnowledge).toHaveBeenCalledWith("tok", "k1", {
        org_id: "o1",
        status: "obsoleto",
      }));
  });

  it("abre el historial bajo demanda y guarda con la revisión de partida", async () => {
    const current = { ...ITEM, revision: 3 };
    vi.mocked(endpoints.listKnowledge).mockResolvedValue([current]);
    vi.mocked(endpoints.updateKnowledge).mockResolvedValue(current);
    vi.mocked(endpoints.listKnowledgeRevisions).mockResolvedValue([
      { revision: 2, recorded_at: ITEM.created_at, actor_id: null, content: { ...ITEM, title: "Anterior" } },
    ]);
    renderBrowser();
    fireEvent.click(await screen.findByText("Historial · v3"));
    expect(await screen.findByText(/Anterior/)).toBeInTheDocument();
    expect(endpoints.listKnowledgeRevisions).toHaveBeenCalledWith("tok", "k1", "o1");
    fireEvent.click(screen.getByText("Editar"));
    fireEvent.click(screen.getByText("Guardar"));
    await waitFor(() => expect(endpoints.updateKnowledge).toHaveBeenCalledWith(
      "tok", "k1", expect.objectContaining({ expected_revision: 3 })));
  });

  it("Editar → Guardar envía los campos editados", async () => {
    vi.mocked(endpoints.listKnowledge).mockResolvedValue([ITEM]);
    vi.mocked(endpoints.updateKnowledge).mockResolvedValue({ ...ITEM, title: "Editado" });
    renderBrowser();
    await screen.findByText("Timeout del PSP");
    fireEvent.click(screen.getByRole("button", { name: /^Editar$/i }));
    const title = screen.getByDisplayValue("Timeout del PSP");
    fireEvent.change(title, { target: { value: "Editado" } });
    fireEvent.click(screen.getByRole("button", { name: /^Guardar$/i }));
    await waitFor(() => expect(endpoints.updateKnowledge).toHaveBeenCalled());
    const [, itemId, body] = vi.mocked(endpoints.updateKnowledge).mock.calls[0];
    expect(itemId).toBe("k1");
    expect(body.title).toBe("Editado");
    expect(body.tags).toEqual(["web"]);
  });

  it("Borrar pide confirmación y llama a deleteKnowledge", async () => {
    vi.mocked(endpoints.listKnowledge).mockResolvedValue([ITEM]);
    vi.mocked(endpoints.deleteKnowledge).mockResolvedValue({ deleted: true });
    renderBrowser();
    await screen.findByText("Timeout del PSP");
    fireEvent.click(screen.getByRole("button", { name: /^Borrar$/i }));
    // confirma en el diálogo
    fireEvent.click(await screen.findByRole("button", { name: /^Borrar$/i, hidden: false }));
    await waitFor(() =>
      expect(endpoints.deleteKnowledge).toHaveBeenCalledWith("tok", "k1", "o1"));
  });

  it("muestra el proyecto del item y ofrece el filtro por proyecto", async () => {
    vi.mocked(endpoints.listKnowledge).mockResolvedValue([
      ITEM,
      { ...ITEM, id: "k2", title: "Otra lección", project: "banca-api" },
    ]);
    renderBrowser();
    await screen.findByText("Timeout del PSP");
    expect(screen.getByText("Proyecto: checkout-suite")).toBeInTheDocument();  // badge con prefijo
    expect(screen.getByText("Proyecto: banca-api")).toBeInTheDocument();
    // el filtro por proyecto aparece (hay proyectos en los datos)
    expect(screen.getByLabelText(/Filtrar por proyecto/i)).toBeInTheDocument();
  });

  it("sin proyectos en los datos, el filtro de proyecto no aparece", async () => {
    vi.mocked(endpoints.listKnowledge).mockResolvedValue([{ ...ITEM, project: undefined }]);
    renderBrowser();
    await screen.findByText("Timeout del PSP");
    expect(screen.queryByLabelText(/Filtrar por proyecto/i)).not.toBeInTheDocument();
  });

  it("un item obsoleto muestra la insignia y ofrece Reactivar", async () => {
    vi.mocked(endpoints.listKnowledge).mockResolvedValue([{ ...ITEM, status: "obsoleto" }]);
    renderBrowser();
    await screen.findByText("Timeout del PSP");
    expect(screen.getByText("Obsoleto")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reactivar/i })).toBeInTheDocument();
  });
});
