// @vitest-environment jsdom
import { expect, it } from "vitest";
import { reportHtml } from "./report";

const report = {
  project: "Checkout", project_id: "id-1", generated_at: "2026-12-17T09:30:00Z",
  total: 14, compared: 10, ready: 2, unresolved: 1, pending: 1, changed: 0,
  open_blockers: 2, recovered: 7, assisted: 2, blocked: 1, outdated: 1,
  before_minutes: 286, after_minutes: 145, before_help: 17, after_help: 3,
};
const origin = "https://example.test";

it("exporta solo el resumen y un enlace al proyecto con acceso restringido", () => {
  const data = { ...report, project: "<img src=x> & prueba", note: "nota privada", participant: "Nombre privado" };
  const html = reportHtml(data, origin);
  const doc = new DOMParser().parseFromString(html, "text/html");
  expect(doc.querySelector("script,img,iframe")).toBeNull();
  expect(doc.body.textContent).toContain(data.project);
  expect(html).not.toMatch(/nota privada|Nombre privado/);
  expect(doc.querySelector("a")?.href).toBe(origin + "/app/brain?informe=id-1#relevo");
  expect(doc.body.textContent).toContain("70 %");
  expect(doc.body.textContent).toContain("10 de 14");
  expect(doc.body.textContent).toContain("sin firma");
  expect([...doc.querySelectorAll("td")].map(el => el.textContent)).toEqual(["286", "145", "17", "3"]);
});

it("distingue un resultado nulo de un resultado de cero", () => {
  const none = { ...report, total: 4, compared: 0, recovered: 0, assisted: 0, blocked: 0, outdated: 0 };
  expect(reportHtml(none, origin)).toContain("Sin datos");
  expect(reportHtml(none, origin)).not.toContain("<table>");
  expect(reportHtml({ ...report, recovered: 0, assisted: 9 }, origin)).toContain(">0 %<");
});

it("rechaza datos incoherentes antes de generar la descarga", () => {
  expect(() => reportHtml({ ...report, compared: 11 }, origin)).toThrow();
  expect(() => reportHtml({ ...report, before_minutes: null }, origin)).toThrow();
});
