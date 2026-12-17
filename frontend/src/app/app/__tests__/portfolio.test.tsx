// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import BrainPage from "@/app/app/brain/page";

const state = vi.hoisted(() => ({ org: "norte", role: "owner", open: vi.fn() }));
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "token", user: { id: "qa" } }),
}));
vi.mock("@/components/providers/org-provider", () => ({
  useActiveOrg: () => ({ activeOrgId: state.org, orgs: [{ id: state.org, name: state.org, role: state.role }] }),
}));
vi.mock("@/components/providers/project-provider", () => ({
  useActiveProject: () => ({ activeProject: "", projects: rows, setActiveProject: state.open }),
}));
const rows = [
  { id: "1", name: "Pagos", key: "pay", blockers: 2, repeated: 1, evidence: 0,
    ready: 0, pending: 0, changed: 0, last_review: "2026-03-01T10:00:00Z" },
  { id: "2", name: "Caja", key: "cash", blockers: 0, repeated: 0, evidence: 5,
    ready: 3, pending: 1, changed: 1, last_review: "2026-02-01T10:00:00Z" },
  { id: "3", name: "Nuevo", key: "new", blockers: null, repeated: 0, evidence: null,
    ready: null, pending: null, changed: null, last_review: null },
];

function setup() {
  vi.stubGlobal("scrollTo", vi.fn());
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ org_id: "norte", projects: rows })));
  vi.stubGlobal("fetch", fetcher);
  const client = new QueryClient();
  const view = () => <QueryClientProvider client={client}><BrainPage /></QueryClientProvider>;
  const page = render(view());
  return { fetcher, refresh: () => page.rerender(view()) };
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  state.org = "norte";
  state.role = "owner";
  state.open.mockClear();
  history.replaceState(null, "", "/app/brain");
});

it("ordena las tres columnas, muestra el desglose y abre el relevo seleccionado", async () => {
  const { fetcher } = setup();
  fireEvent.click(screen.getByText("Ver cartera"));
  await screen.findByText("3 de 3 proyectos");
  expect(fetcher).toHaveBeenCalledWith("/api/v2/brain/portfolio?org_id=norte", expect.anything());
  const order = () => screen.getAllByRole("article").map(row => within(row).getByRole("heading").textContent);
  expect(order()).toEqual(["Pagos", "Caja", "Nuevo"]);
  fireEvent.click(screen.getByRole("button", { name: /^Bloqueos abiertos/ }));
  expect(order()).toEqual(["Caja", "Pagos", "Nuevo"]);
  fireEvent.click(screen.getByRole("button", { name: /^Último ensayo/ }));
  expect(order()).toEqual(["Caja", "Pagos", "Nuevo"]);
  fireEvent.click(screen.getByRole("button", { name: /^Evidencia pendiente/ }));
  expect(order()).toEqual(["Caja", "Pagos", "Nuevo"]);
  fireEvent.click(screen.getByRole("button", { name: /Nuevo · Bloqueos abiertos · Sin datos/ }));
  expect(screen.getByText(/Sin ensayos validados/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Pagos · Bloqueos abiertos · 2/ }));
  expect(screen.getByText(/Bloqueos al repetir · 1/)).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "cash" } });
  expect(order()).toEqual(["Caja"]);
  fireEvent.click(screen.getByRole("button", { name: /Caja · Evidencia pendiente · 5/ }));
  expect(screen.getByText(/Por repetir · 3/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Abrir relevo de Caja" }));
  expect(state.open).toHaveBeenCalledWith("cash");
  expect(location.hash).toBe("#relevo");
});

it("descarta la cartera al cambiar de organización y rechaza respuestas de otro cliente", async () => {
  const { refresh } = setup();
  fireEvent.click(screen.getByText("Ver cartera"));
  await screen.findByText("3 de 3 proyectos");
  state.org = "sur";
  refresh();
  expect(screen.queryByText("3 de 3 proyectos")).toBeNull();
  fireEvent.click(screen.getByText("Ver cartera"));
  expect(await screen.findByRole("alert")).toHaveTextContent("permisos");
  expect(screen.queryByRole("article")).toBeNull();
});

it.each(["member", "viewer"])("oculta la cartera a %s", role => {
  state.role = role;
  const { fetcher } = setup();
  expect(screen.queryByText("Ver cartera")).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});
