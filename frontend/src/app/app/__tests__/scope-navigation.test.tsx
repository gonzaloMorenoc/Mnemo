// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const scope = vi.hoisted(() => ({ activeOrgId: "uno", activeProject: "checkout" }));
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "tok", user: { id: "qa" } }),
}));
vi.mock("@/components/providers/org-provider", () => ({ useActiveOrg: () => scope }));
vi.mock("@/components/providers/project-provider", () => ({
  useActiveProject: () => scope, projectParam: (project: string) => ({ project }),
}));
vi.mock("@/lib/api/endpoints", () => ({
  listRuns: vi.fn(), getBriefing: vi.fn(), getCertificate: vi.fn(), getActions: vi.fn(),
  getTriageVerdicts: vi.fn(), getDefects: vi.fn(), getDefectLineage: vi.fn(), listKnowledge: vi.fn(),
}));

import * as api from "@/lib/api/endpoints";
import AutopilotPage from "../autopilot/page";
import DefectsPage from "../defects/page";

const runId = "df5bff8e-f3af-42fb-84ba-603f5a1b431c";
const family = {
  id: "a", title: "Reembolso", status: "open", occurrence_count: 7, projects: ["web"],
  last_seen: null, first_seen: null,
};

function mount(Page: typeof AutopilotPage, url: string) {
  window.history.replaceState(null, "", url);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}><Page /></QueryClientProvider>;
  const view = render(tree());
  return () => view.rerender(tree());
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  scope.activeOrgId = "uno";
  scope.activeProject = "checkout";
  window.history.replaceState(null, "", "/");
});

it("no pide el linaje de una familia ajena aunque aparezca en la URL", async () => {
  vi.mocked(api.getDefects).mockResolvedValue([family]);
  vi.mocked(api.getDefectLineage).mockResolvedValue({ family, failures: [{
    id: "failure", test_name: "refund", run_id: runId, source: "junit", error_type: null, created_at: null, project: "web",
  }] });
  vi.mocked(api.listKnowledge).mockResolvedValue([]);
  const update = mount(DefectsPage, "/app/defects?family=otra");
  expect(await screen.findByText(/no está en esta selección/)).toBeInTheDocument();
  expect(api.getDefectLineage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Ver primera familia"));
  expect(await screen.findByText("Analizar causa raíz")).toBeInTheDocument();
  expect(api.getDefectLineage).toHaveBeenCalledWith("tok", "a");
  expect(screen.getByRole("link", { name: /Ver ejecución de refund/ }))
    .toHaveAttribute("href", "/app/autopilot?run=" + runId);
  scope.activeOrgId = "dos";
  vi.mocked(api.getDefects).mockResolvedValue([]);
  update();
  expect(screen.queryByText("Analizar causa raíz")).toBeNull();
  expect(await screen.findByText(/Aún no hay familias/)).toBeInTheDocument();
  expect(api.getDefectLineage).toHaveBeenCalledTimes(1);
});

it("un enlace ajeno a la organización no activa el análisis ni la firma", async () => {
  vi.mocked(api.listRuns).mockResolvedValue([{ id: "otro", project: "web", failures: 0, source: "junit" }]);
  mount(AutopilotPage, "/app/autopilot?run=" + runId);
  expect(await screen.findByRole("alert")).toHaveTextContent(/no disponible en esta organización/);
  expect(api.listRuns).toHaveBeenCalledWith("tok", "uno", { run_id: runId });
  expect(api.getBriefing).not.toHaveBeenCalled();
  expect(api.getCertificate).not.toHaveBeenCalled();
  expect(screen.queryByText("Publicar gate")).toBeNull();
});

it.each(["activeOrgId", "activeProject"] as const)("cierra el análisis al cambiar %s", async key => {
  vi.mocked(api.listRuns).mockResolvedValueOnce([{ id: runId, project: "checkout", failures: 0, source: "junit" }])
    .mockResolvedValue([]);
  vi.mocked(api.getBriefing).mockResolvedValue({ summary: "Entrega lista", highlights: [], verdict: "apto",
    recommendation: "Continuar", citations: [] });
  vi.mocked(api.getActions).mockResolvedValue([]);
  vi.mocked(api.getTriageVerdicts).mockResolvedValue([]);
  vi.mocked(api.getCertificate).mockRejectedValue(Object.assign(new Error(), { status: 404 }));
  const update = mount(AutopilotPage, "/app/autopilot?run=" + runId);
  expect(await screen.findByText("Entrega lista")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Acta y publicación" }));
  expect(screen.getByText("Publicar gate")).toBeVisible();
  scope[key] = "dos";
  update();
  expect(screen.queryByText("Entrega lista")).toBeNull();
  expect(screen.queryByText("Publicar gate")).toBeNull();
  expect(window.location.search).toBe("");
  expect(await screen.findByText(/Aún no hay runs/)).toBeInTheDocument();
});
