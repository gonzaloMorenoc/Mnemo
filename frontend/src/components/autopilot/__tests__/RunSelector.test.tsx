// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "tok" }),
}));
vi.mock("@/lib/api/endpoints", () => ({
  ingestReport: vi.fn(),
  listRuns: vi.fn(),
}));

import { RunSelector } from "@/components/autopilot/RunSelector";
import * as endpoints from "@/lib/api/endpoints";
import type { RunListItem } from "@/lib/api/types";

const RUN: RunListItem = {
  id: "r1", project: "checkout-suite", source: "junit", commit_sha: "abc",
  created_at: "2026-07-22T10:00:00+00:00", verdict: "no-apto", risk_score: 20,
  failures: 3,
};

function renderSelector(onRunId = vi.fn(), project = "") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RunSelector orgId="o1" activeProject={project} onRunId={onRunId} />
    </QueryClientProvider>,
  );
  return onRunId;
}

afterEach(() => {
  vi.clearAllMocks();
  cleanup();
});

describe("RunSelector — histórico de runs recientes", () => {
  it("lista los runs con proyecto, fallos y veredicto semántico", async () => {
    vi.mocked(endpoints.listRuns).mockResolvedValue([RUN]);
    renderSelector();
    await waitFor(() => expect(screen.getByText("checkout-suite")).toBeInTheDocument());
    expect(screen.getByText("3 fallos")).toBeInTheDocument();
    expect(screen.getByText("No apto")).toBeInTheDocument();
    expect(endpoints.listRuns).toHaveBeenCalledWith("tok", "o1", { limit: 8 });
  });

  it("clic en un run reciente selecciona su id (adiós pegar UUIDs)", async () => {
    vi.mocked(endpoints.listRuns).mockResolvedValue([RUN]);
    const onRunId = renderSelector();
    await screen.findByText("checkout-suite");
    fireEvent.click(screen.getByRole("button", { name: /checkout-suite/i }));
    expect(onRunId).toHaveBeenCalledWith("r1");
  });

  it("sin runs: mensaje de vacío con CTA implícito", async () => {
    vi.mocked(endpoints.listRuns).mockResolvedValue([]);
    renderSelector();
    await waitFor(() =>
      expect(screen.getByText(/Aún no hay runs/i)).toBeInTheDocument());
  });
});

it("distingue del historial vacío un historial que no ha cargado", async () => {
  vi.mocked(endpoints.listRuns).mockRejectedValueOnce(new Error("offline"));
  renderSelector();
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo cargar el historial");
  expect(screen.queryByText(/Aún no hay runs/)).toBeNull();
});

it("aplica el proyecto al historial y al informe sin cambiar la organización", async () => {
  vi.mocked(endpoints.listRuns).mockResolvedValue([]);
  vi.mocked(endpoints.ingestReport).mockRejectedValueOnce(new Error("Informe incompleto"));
  renderSelector(vi.fn(), "pagos");
  expect(screen.getByLabelText("Proyecto")).toHaveValue("pagos");
  await screen.findByText(/Aún no hay runs/);
  expect(endpoints.listRuns).toHaveBeenCalledWith("tok", "o1", { limit: 8, project: "pagos" });
  fireEvent.drop(screen.getByRole("button", { name: "Subir archivo" }), {
    dataTransfer: { files: [new File(["<xml/>"], "pruebas.xml")] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Analizar informe" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Informe incompleto");
  const form = vi.mocked(endpoints.ingestReport).mock.calls[0][1];
  expect(form.get("project")).toEqual("pagos");
  expect(form.get("org_id")).toEqual("o1");
});
