// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import BrainPage from "@/app/app/brain/page";

const state = vi.hoisted(() => ({ project: "pagos & envíos", org: "org" }));
vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "token", user: { id: "qa" } }),
}));
vi.mock("@/components/providers/org-provider", () => ({ useActiveOrg: () => ({ activeOrgId: state.org }) }));
vi.mock("@/components/providers/project-provider", () => ({
  useActiveProject: () => ({ activeProject: state.project, projects: state.project ? [{ id: "p1", key: state.project, name: state.project }] : [], setActiveProject: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const task = { prompt: "Justifica tu decisión", run_id: "r1" };
const drill = { id: "d", version: 3, mine: true, state: "draft", tasks: [task], answers: [] };
const data = {
  role: "member", sources: [], gaps: [], gap_count: 0, recent: [], tests: {}, active: 0, tasks: [task],
  continuity: { score: null, dimensions: [] }, drills: [], blockers: [], blocker_count: 0,
};

function setup(payload: object, status = 200) {
  vi.stubGlobal("scrollTo", vi.fn());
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
  history.replaceState(null, "", "/app/brain");
  state.org = "org";
  state.project = "pagos & envíos";
});

it("no agrega datos de varios proyectos al quitar el filtro", () => {
  state.project = "";
  expect(setup(data)).not.toHaveBeenCalled();
  expect(screen.getByText(/Todavía no hay proyectos activos/)).toBeInTheDocument();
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
  fireEvent.click(screen.getByRole("button", { name: /^Relevo/ }));
  expect(screen.queryByText("Iniciar ensayo")).toBeNull();
});

it("envía resultados completos con versión y proyecto sin calcular autonomía antes de revisión", async () => {
  const fetcher = setup({ ...data, drills: [drill] });
  fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
  const submit = screen.getByRole("button", { name: "Enviar a revisión" });
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: "Con ayuda" }));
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

it("conserva una nota sin minutos al cambiar de vista y recuperarse de un fallo de servicio", async () => {
  const fetcher = setup({ ...data, drills: [drill] });
  fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Bloqueada" }));
  fireEvent.change(screen.getByLabelText(/impidió/), { target: { value: "Falta el procedimiento" } });
  fireEvent.click(screen.getByRole("button", { name: "Resumen" }));
  fireEvent.click(screen.getByRole("button", { name: "Continuar mi ensayo" }));
  expect(screen.getByRole("button", { name: "Guardar borrador" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Enviar a revisión" })).toBeDisabled();
  fetcher.mockResolvedValueOnce(new Response("{}", { status: 502 }));
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo actualizar");
  expect(screen.getByDisplayValue("Falta el procedimiento")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Reintentar"));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  fireEvent.click(screen.getByText("Guardar borrador"));
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    method: "POST", body: expect.stringContaining('"note":"Falta el procedimiento","minutes":0'),
  })));
});

it("permite recuperar la nota local sin sobrescribir una edición de otra sesión", async () => {
  const fetcher = setup({ ...data, drills: [drill] });
  fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
  fireEvent.click(screen.getByRole("radio", { name: "Sin ayuda" }));
  fireEvent.change(screen.getByLabelText("Evidencia y resultado"), { target: { value: "Mi nota" } });
  const updated = { ...drill, version: 4, answers: [{ outcome: "independent", note: "Otra nota", minutes: 5, interventions: 0 }] };
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ ...data, drills: [updated] })));
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("cambió en otra sesión");
  expect(screen.getByDisplayValue("Mi nota")).toBeInTheDocument();
  expect(screen.getByText("Guardar borrador")).toBeDisabled();
  fireEvent.click(screen.getByText("Cargar versión guardada"));
  expect(screen.getByDisplayValue("Otra nota")).toBeInTheDocument();
  expect(screen.getByText("Enviar a revisión")).toBeEnabled();
});

it("retira los datos del panel cuando la sesión pierde acceso", async () => {
  const fetcher = setup({ ...data, drills: [drill] });
  fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
  fetcher.mockResolvedValueOnce(new Response("{}", { status: 403 }));
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("ya no está disponible");
  expect(screen.queryByText(task.prompt)).toBeNull();
  expect(screen.queryByText("Guardar borrador")).toBeNull();
});

it("filtra las alertas priorizadas y abre la ejecución del primer ejemplo", async () => {
  setup({ ...data, gap_count: 7, gaps: [
    { kind: "guide", title: "Falta manual", action: "Escribe un procedimiento", refs: [] },
    { kind: "failure", title: "Prueba fallida", action: "Revisa CI", refs: [],
      examples: ["refundA", "refundB"], affected: 4, run_id: "r&1" },
  ] });
  fireEvent.change(await screen.findByLabelText("Filtrar lagunas"), { target: { value: "Pruebas" } });
  expect(screen.getByText("1 de 7")).toBeInTheDocument();
  expect(screen.queryByText("Falta manual")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /refundA/ }));
  expect(screen.getByText(/refundB y 2 más/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Ver ejecución del primer ejemplo/ })).toHaveAttribute("href", "/app/autopilot?run=r%261");
});

it("inicia la repetición con el bloqueo y la revisión, sin reenviar la tarea", async () => {
  const key = { drill_id: "original", task_index: 2, item_id: "ficha", revision: 3 };
  const fetcher = setup({ ...data, repeat_options: [{ ...key, task, title: "Procedimiento" }] });
  fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
  fireEvent.click(screen.getByRole("button", { name: "Repetir tarea" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith(
    "/api/v2/brain/drills?org_id=org&project=pagos+%26+env%C3%ADos",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "repeat", ...key }) })));
});

it.each([[0, 0, "Sin datos"], [2, 0, "0 de 2 · 0 %"], [3, 2, "2 de 3 · 67 %"]] as const)(
  "separa las tareas repetidas de las recuperadas con %i comparaciones y %i éxitos",
  async (compared, recovered, label) => {
    setup({ ...data, role: "admin", recovery: { total: 10, changed: 1, compared, recovered, items: [] } });
    fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
    const report = within(screen.getByRole("region", { name: "¿Funcionó la solución?" }));
    expect(report.getByText(label)).toBeVisible();
    expect(screen.getByText(compared + " de 10")).toBeVisible();
    expect(screen.queryByText("Repetir tarea")).toBeNull();
  });

it("contrasta los tiempos y advierte si la solución ya no está vigente", async () => {
  const pair = {
    drill_id: "d", task_index: 0, task, status: "compared", current: false,
    original_date: "2026-12-01T10:00:00Z", repeat_date: "2026-12-03T10:00:00Z",
    original: { outcome: "blocked", minutes: 17, interventions: 2 },
    result: { outcome: "independent", minutes: 5, interventions: 0 },
    solution: { item_id: "guide", revision: 2 },
  };
  setup({ ...data, role: "owner", recovery: { total: 1, compared: 1, recovered: 1, changed: 0, items: [pair] } });
  fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
  const report = within(screen.getByRole("region", { name: "¿Funcionó la solución?" }));
  fireEvent.click(report.getByText(/Comparación validada/));
  expect(report.getByText(/17 min · 2 intervenciones/)).toBeVisible();
  expect(report.getByText(/5 min · 0 intervenciones/)).toBeVisible();
  expect(report.getByText(/La solución cambió/)).toBeVisible();
});

it("vuelve a consultar los permisos al descargar y avisa si se han revocado", async () => {
  const fetcher = setup({ ...data, project: state.project, role: "admin", recovery: { total: 0 } });
  fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
  fetcher.mockResolvedValueOnce(new Response("{}", { status: 403 }));
  fireEvent.click(screen.getByRole("button", { name: "Descargar informe HTML" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("comprueba tus permisos");
  expect(fetcher).toHaveBeenLastCalledWith("/api/v2/brain/report?org_id=org&project=pagos+%26+env%C3%ADos",
    expect.objectContaining({ method: "GET", cache: "no-store" }));
});

it("un enlace del informe nunca muestra otro proyecto activo", () => {
  history.replaceState(null, "", "/app/brain?informe=otro#relevo");
  const fetcher = setup(data);
  expect(screen.getByText(/proyecto no está disponible/)).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it("cancela el informe en curso al cambiar de cliente con un proyecto homónimo", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let signal: AbortSignal | undefined;
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path.includes("/report?")) {
      signal = init.signal ?? undefined;
      return new Promise<Response>(() => {});
    }
    const owner = path.includes("org_id=org&");
    return new Response(JSON.stringify({ ...data, project: state.project,
      role: owner ? "owner" : "member", recovery: owner ? { total: 0 } : undefined }));
  });
  vi.stubGlobal("fetch", fetcher);
  history.replaceState(null, "", "/app/brain#relevo");
  const page = () => <QueryClientProvider client={client}><BrainPage /></QueryClientProvider>;
  const view = render(page());
  fireEvent.click(await screen.findByText("Descargar informe HTML"));
  expect(signal?.aborted).toBe(false);
  state.org = "sur";
  view.rerender(page());
  expect(signal?.aborted).toBe(true);
  await screen.findByText("Iniciar ensayo");
  expect(screen.queryByText("Descargar informe HTML")).toBeNull();
});

it.each(["p1", "otro"])("comprueba la identidad del informe para proyectos homónimos (%s)", async id => {
  const fetcher = setup({ ...data, project: state.project, role: "admin", recovery: { total: 0 } });
  fireEvent.click(await screen.findByRole("button", { name: /^Relevo/ }));
  const createObjectURL = vi.fn(() => "blob:informe");
  vi.stubGlobal("URL", class extends URL { static createObjectURL = createObjectURL; });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({
      project_id: id, project: state.project, generated_at: "2026-12-17T09:30:00Z",
      total: 0, compared: 0, ready: 0, unresolved: 0, pending: 0, changed: 0,
      open_blockers: 0, recovered: 0, assisted: 0, blocked: 0, outdated: 0,
    })));
    fireEvent.click(screen.getByText("Descargar informe HTML"));
    if (id === "p1") {
      await waitFor(() => expect(click).toHaveBeenCalledOnce());
    } else {
      expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo generar");
      expect(createObjectURL).not.toHaveBeenCalled();
      expect(click).not.toHaveBeenCalled();
    }
  } finally {
    click.mockRestore();
  }
});

it("actualiza el destino del informe al navegar sin cambiar de fragmento", async () => {
  history.replaceState(null, "", "/app/brain?informe=otro#relevo");
  const fetcher = setup(data);
  expect(fetcher).not.toHaveBeenCalled();
  history.replaceState(null, "", "/app/brain?informe=p1#relevo");
  fireEvent(window, new PopStateEvent("popstate"));
  expect(await screen.findByText("Iniciar ensayo")).toBeVisible();
});
