// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Practice } from "../Practice";

vi.mock("@/components/providers/auth-provider", () => ({ useAuth: () => ({ user: { id: "qa" } }) }));

const path = {
  project: "caja", role: "member", domains: ["Pagos"], task_signature: "a".repeat(64), total: 3,
  counts: { new: 1, blocked: 1, independent: 1, assisted: 0 }, current: null,
  steps: [
    { kind: "flujo", state: "blocked", task: { prompt: "Recorre el flujo" },
      source: { id: "1", title: "Devolución", project: "caja", revision: 3, source: "manual" } },
    { kind: "incident", state: "new", test: "refundCard", task: { prompt: "Justifica el fallo", run_id: "r&1" } },
  ],
};
const response = (data: object) => new Response(JSON.stringify(data));
function setup(data: object = path) {
  const fetcher = vi.fn(async () => response(data));
  vi.stubGlobal("fetch", fetcher);
  const cache = new QueryClient();
  const view = (userId: string) => <QueryClientProvider client={cache}>
    <Practice org="norte" project="caja" userId={userId} token="token" />
  </QueryClientProvider>;
  const page = render(view("qa"));
  return { fetcher, changeUser: () => page.rerender(view("otra")) };
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("filtra por objetivo y dominio, muestra pruebas reales e inicia solo la ruta confirmada", async () => {
  const { fetcher } = setup();
  expect(await screen.findByText("Consultar ficha · v3")).toBeVisible();
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
  expect(screen.getByRole("link", { name: /Consultar ejecución/ })).toHaveAttribute("href", "/app/autopilot?run=r%261");
  fireEvent.change(screen.getByLabelText("Objetivo"), { target: { value: "technical" } });
  fireEvent.change(await screen.findByLabelText("Área"), { target: { value: "Pagos" } });
  const button = await screen.findByText("Iniciar práctica");
  expect(fetcher).toHaveBeenLastCalledWith("/api/v2/brain/learning?org_id=norte&project=caja&track=technical&domain=Pagos",
    expect.objectContaining({ method: "GET" }));
  fetcher.mockResolvedValueOnce(response({ ok: true })).mockResolvedValueOnce(response({ ...path, current: "draft" }));
  fireEvent.click(button);
  expect(await screen.findByText("Continuar mi ensayo")).toHaveAttribute("href", "/app/brain#relevo");
  expect(fetcher).toHaveBeenCalledWith("/api/v2/brain/drills?org_id=norte&project=caja", expect.objectContaining({
    method: "POST", body: JSON.stringify({ action: "practice", task_signature: path.task_signature, track: "technical", domain: "Pagos" }),
  }));
});

it("retira la ruta al cambiar de cuenta y descarta respuestas de otro proyecto", async () => {
  const { fetcher, changeUser } = setup();
  await screen.findByText("Consultar ficha · v3");
  fetcher.mockResolvedValueOnce(response({ ...path, project: "otro" }));
  changeUser();
  expect(screen.queryByText("Consultar ficha · v3")).toBeNull();
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo consultar");
  expect(screen.queryByText("Iniciar práctica")).toBeNull();
});

it.each(["draft", "submitted"])("no duplica un ensayo en estado %s", async current => {
  setup({ ...path, current });
  await screen.findByText(current === "draft" ? "Continuar mi ensayo" : "Consultar ensayo enviado");
  expect(screen.queryByText("Iniciar práctica")).toBeNull();
});

it("distingue la ausencia de datos y respeta la cuenta de solo lectura", async () => {
  setup({ ...path, role: "viewer", total: 0, steps: [] });
  expect(await screen.findByText("Sin datos")).toBeVisible();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByText("Iniciar práctica")).toBeNull();
  expect(screen.queryByText(/Has resuelto/)).toBeNull();
});

it("explica un cambio de revisión y permite recargar", async () => {
  const { fetcher } = setup();
  const start = await screen.findByText("Iniciar práctica");
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ detail: "La ficha cambió" }), { status: 409 }));
  fireEvent.click(start);
  expect(await screen.findByRole("alert")).toHaveTextContent("La ficha cambió");
  fireEvent.click(screen.getByText("Actualizar ruta"));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
