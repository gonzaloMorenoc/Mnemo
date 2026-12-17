// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import BrainPage from "@/app/app/brain/page";

const state = vi.hoisted(() => ({ project: "pagos & envíos" }));
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "token", user: { id: "qa" } }),
}));
vi.mock("@/components/providers/org-provider", () => ({ useActiveOrg: () => ({ activeOrgId: "org" }) }));
vi.mock("@/components/providers/project-provider", () => ({
  useActiveProject: () => ({ activeProject: state.project, projects: [], setActiveProject: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const task = { prompt: "Justifica tu decisión", run_id: "r1" };
const drill = { id: "d", version: 3, mine: true, state: "draft", tasks: [task], answers: [] };
const data = {
  role: "member", sources: [], gaps: [], gap_count: 0, recent: [], tests: {}, active: 0, tasks: [task],
  continuity: { score: null, dimensions: [] }, drills: [], blockers: [], blocker_count: 0,
};

function setup(payload: object, status = 200) {
  const fetcher = vi.fn(async () => new Response(JSON.stringify(payload), { status }));
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = <QueryClientProvider client={client}><BrainPage /></QueryClientProvider>;
  render(page);
  return fetcher;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  state.project = "pagos & envíos";
});

it("no agrega datos de varios proyectos al quitar el filtro", () => {
  state.project = "";
  expect(setup(data)).not.toHaveBeenCalled();
  expect(screen.getByText(/Elige un proyecto/)).toBeInTheDocument();
});

it("distingue un fallo de servicio de un panel sin lagunas", async () => {
  setup({}, 502);
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo actualizar");
  expect(screen.queryByText(/Sin alertas/)).toBeNull();
});

it("indica el análisis parcial y evita inventar puntuaciones o permitir ensayos a viewers", async () => {
  setup({ ...data, partial: true, role: "viewer" });
  expect(await screen.findByRole("status")).toHaveTextContent("Análisis parcial");
  expect(screen.getByText("Sin evaluar")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Relevo" }));
  expect(screen.queryByText("Iniciar ensayo")).toBeNull();
});

it("envía resultados completos con versión y proyecto sin calcular autonomía antes de revisión", async () => {
  const fetcher = setup({ ...data, drills: [drill] });
  fireEvent.click(await screen.findByRole("button", { name: "Relevo" }));
  const submit = screen.getByRole("button", { name: "Enviar a revisión" });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByRole("combobox", { name: "Resultado" }), { target: { value: "assisted" } });
  fireEvent.change(screen.getByLabelText(/Minutos empleados/), { target: { value: "9" } });
  fireEvent.change(screen.getByLabelText("Evidencia y resultado"), { target: { value: "Revisé el informe" } });
  expect(submit).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/Intervenciones/), { target: { value: "2" } });
  fireEvent.click(submit);
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith(
    "/api/v2/brain/drills?org_id=org&project=pagos+%26+env%C3%ADos",
    expect.objectContaining({ method: "POST", body: JSON.stringify({
      action: "submit", answers: [{ outcome: "assisted", note: "Revisé el informe", minutes: 9, interventions: 2 }],
      drill_id: "d", version: 3,
    }) })));
  expect(screen.getByText("Sin evaluar")).toBeInTheDocument();
});

it("solo ofrece validar ensayos ajenos y exige la justificación", async () => {
  const submitted = { ...drill, submitted_at: "2026-01-01T10:00:00Z", state: "submitted",
    answers: [{ outcome: "blocked", note: "Falta el entorno", minutes: 8, interventions: 0 }] };
  setup({ ...data, role: "owner", drills: [submitted, { ...submitted, id: "d2", mine: false, participant: "Eva" }] });
  fireEvent.click(await screen.findByRole("button", { name: /Relevo/ }));
  fireEvent.click(screen.getByText(/Eva ·/));
  fireEvent.click(screen.getByText(/Mi ensayo ·/));
  expect(screen.getByText("Retirar y editar")).toBeInTheDocument();
  expect(screen.getByText("Validar ensayo")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Justificación de la revisión"), { target: { value: "Confirmado" } });
  expect(screen.getByText("Validar ensayo")).toBeEnabled();
});
