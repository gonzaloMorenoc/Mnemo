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

it.each(["ejecucion/W-999", "defecto/35", "defecto/0/extra", "grafo/1", "desconocido"])(
  "detecta el enlace inválido #%s sin inventar una selección", async hash => {
    window.history.replaceState(null, "", "/demo#" + hash);
    render(<Demo />);
    expect(screen.getByRole("alert")).toHaveTextContent("Enlace de demo no disponible");
    expect(screen.queryByText("Simular ticket de reembolso")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByText("Volver al proyecto"));
    expect(await screen.findByText("Dos reembolsos.")).toBeVisible();
  },
);

it("aísla los tickets por ejecución y proyecto hasta reiniciar", async () => {
  window.history.replaceState(null, "", "/demo#ejecucion/W-217");
  render(<Demo />);
  fireEvent.click(screen.getByText("Simular ticket de reembolso"));
  expect(screen.getByRole("status")).toHaveTextContent("W-217");
  fireEvent.click(screen.getByRole("button", { name: /M-093/ }));
  expect(await screen.findByText("Simular ticket de reembolso")).toBeInTheDocument();
  expect(screen.queryByText(/Ver corrección web/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /W-217/ }));
  expect(await screen.findByRole("status")).toHaveTextContent("W-217");
  fireEvent.click(screen.getByText("Reiniciar demo"));
  fireEvent.click(await screen.findByText("Ver W-217"));
  expect(await screen.findByText("Simular ticket de reembolso")).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

it("lleva la guía desde la entrega bloqueada hasta la corrección antes del relevo", async () => {
  render(<Demo />);
  fireEvent.click(screen.getByText(/Visita guiada/));
  fireEvent.click(screen.getByText("Ver W-217"));
  fireEvent.click(await screen.findByText(/Ver corrección web/));
  expect(await screen.findByText("Regresión superada")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Ensayar el relevo"));
  expect(await screen.findByRole("heading", { name: "Ensayo de relevo" })).toHaveFocus();
  expect(fetch).not.toHaveBeenCalled();
});

it("en móvil muestra el detalle al elegir una ejecución al final del historial", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  window.history.replaceState(null, "", "/demo#ejecucion/M-094");
  render(<Demo />);
  expect(screen.getByText("Informe incompleto")).toBeVisible();
  const detail = screen.getByRole("region", { name: "Detalle de la ejecución" });
  detail.scrollIntoView = vi.fn();
  fireEvent.click(screen.getByRole("button", { name: /M-092/ }));
  await waitFor(() => expect(detail).toHaveFocus());
  expect(detail.scrollIntoView).toHaveBeenCalled();
  expect(screen.queryByText("Informe incompleto")).toBeNull();
});

it("distingue la decisión equivocada del ejemplo del equipo y permite repetir", async () => {
  window.history.replaceState(null, "", "/demo#seguros/relevo");
  render(<Demo />);
  fireEvent.click(await screen.findByText(/350 €, descontando/));
  fireEvent.click(screen.getByText("Consultar resultado"));
  await screen.findByText("Qué cambió en el proyecto");
  expect(screen.getByText("Revisa lo que ya se ha liquidado")).toBeVisible();
  expect(screen.getByText(/350 €, descontando/)).toBeVisible();
  expect(screen.queryByText("Relevo superado")).toBeNull();
  expect(screen.getByText(/Tu respuesta no modifica/)).toBeVisible();
  fireEvent.click(screen.getByText("Volver a practicar"));
  expect(await screen.findByText(/Elige una acción/)).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});
