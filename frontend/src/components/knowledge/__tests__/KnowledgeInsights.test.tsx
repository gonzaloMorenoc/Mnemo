// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { KnowledgeInsights, ReviewSource } from "../KnowledgeInsights";
import { getKnowledgeInsights, getKnowledgeItem } from "@/lib/api/endpoints";

vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ accessToken: "tok" }) }));
vi.mock("@/lib/api/endpoints", () => ({ getKnowledgeInsights: vi.fn(), getKnowledgeItem: vi.fn() }));

function show(project = "A") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><KnowledgeInsights orgId="org" project={project} /></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it.each([true, false])("muestra la evidencia de la ficha sin tener que editarla, solo lectura %s", async readOnly => {
  const source = { id: "1", title: "Límite", project: "A", source: "manual", revision: 1, domain: "OTP" };
  vi.mocked(getKnowledgeItem).mockResolvedValue({ ...source, kind: "regla_negocio", created_at: "2026-04-04",
    tags: ["test:otp"], confidence: "confirmado", approach: "Probar 4 intentos", outcome: "Se bloquea" });
  render(<QueryClientProvider client={new QueryClient()}>
    <ReviewSource source={source} orgId="org" token="tok" readOnly={readOnly} />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Límite/ }));
  expect(await screen.findByText("Se bloquea")).toBeInTheDocument();
  expect(screen.getByText("Probar 4 intentos")).toBeInTheDocument();
  expect(screen.getByText("test:otp")).toBeInTheDocument();
  expect(!!screen.queryByRole("button", { name: "Editar" })).toBe(!readOnly);
});

it("requiere proyecto antes de consultar", () => {
  show("");
  expect(screen.getByText(/Selecciona un proyecto/)).toBeInTheDocument();
  expect(getKnowledgeInsights).not.toHaveBeenCalled();
});

it("explica las discrepancias, permite ajustar antigüedad y distingue cobertura desconocida", async () => {
  const source = { id: "1", title: "Límite", project: "A", source: "jira", revision: 2, domain: "OTP" };
  vi.mocked(getKnowledgeInsights).mockResolvedValue({
    analyzed: 2, days: 90, project: "A", partial: true,
    conflicts: [{ left: source, right: { ...source, id: "2" }, rule: "quantity",
      left_quote: "Máximo 3 intentos", right_quote: "Máximo 5 intentos" }],
    stale: [{ ...source, age_days: 102 }],
    impacts: [{ ...source, changed_at: "2026-12-01", fields: ["approach"], risks: [],
      tests: [], risk_count: 0, test_count: 0, passing: 0 }],
  });
  show();
  expect(await screen.findByText(/Máximo 3/)).toBeInTheDocument();
  expect(screen.getByText(/Máximo 5/)).toBeInTheDocument();
  expect(screen.getByText(/Análisis parcial/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Impacto"));
  expect(screen.getByText(/Cobertura desconocida/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Antigüedad"));
  expect(screen.getByText(/102 días/)).toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "30" } });
  await waitFor(() => expect(getKnowledgeInsights).toHaveBeenLastCalledWith("tok", "org", "A", 30));
});

it("no confunde un fallo del servicio con ausencia de avisos", async () => {
  vi.mocked(getKnowledgeInsights).mockRejectedValue(new Error("offline"));
  show();
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo analizar");
});
