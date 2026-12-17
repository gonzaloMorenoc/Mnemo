// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Demo } from "./Demo";
import { continuity, families, graph, runs } from "./story";

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn());
  window.history.replaceState(null, "", "/demo");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("mantiene los índices iniciales y todas las referencias del caso", () => {
  expect(continuity(0).score).toBe(86);
  expect(continuity(1).score).toBe(19);
  const nodes = new Set(graph.nodes.map(n => n.id));
  for (const e of graph.edges) {
    expect(nodes.has(e.source)).toBe(true);
    expect(nodes.has(e.target)).toBe(true);
  }
  expect(new Set(runs.map(r => r.id)).size).toBe(runs.length);
  for (const run of runs) for (const i of run.failures) expect(families[i]).toBeDefined();
});

it("abre un enlace directo, permite clasificar y restablece toda la visita sin peticiones", async () => {
  window.history.replaceState(null, "", "/demo#defecto/1");
  render(<Demo />);
  const label = screen.getByRole("combobox");
  expect(label).toHaveValue("flaky");
  fireEvent.change(label, { target: { value: "maintenance" } });
  expect(label).toHaveValue("maintenance");
  fireEvent.click(screen.getByText("Reiniciar demo"));
  await screen.findByText("Dos reembolsos.");
  fireEvent.click(screen.getByText("Defect DNA"));
  fireEvent.click(await screen.findByText("Cupón intermitente"));
  await waitFor(() => expect(screen.getByRole("combobox")).toHaveValue("flaky"));
  expect(fetch).not.toHaveBeenCalled();
});

it("permite recorrer la corrección y practicar sin firmar ni publicar", async () => {
  render(<Demo />);
  fireEvent.click(screen.getByText("Ver W-217"));
  fireEvent.click(await screen.findByText("Simular ticket de reembolso"));
  expect(screen.getByText(/Ticket simulado/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Ver corrección web/));
  fireEvent.click(await screen.findByText("Ver acta de ejemplo"));
  expect(screen.getByText(/sin firma ni validez/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Ensayar el relevo"));
  fireEvent.click(await screen.findByText(/Enviar otra solicitud/));
  expect(screen.getByText(/Revisa el riesgo/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Consultar el movimiento/));
  expect(screen.getByText("Relevo superado")).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

it("cambia de proyecto sin mezclar preguntas ni fuentes", () => {
  render(<Demo />);
  expect(screen.getByText(/Con qué pedido/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Cartera móvil/ }));
  expect(screen.queryByText(/Con qué pedido/)).toBeNull();
  fireEvent.click(screen.getByText(/Quién mantiene/));
  expect(screen.getByText(/Fuente · Entorno/)).toBeVisible();
});
