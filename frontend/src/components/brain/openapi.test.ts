import { expect, it } from "vitest";
import { compareContracts, maxBytes } from "./openapi";
import { dependency, matchingCards, type Card } from "./analysis";

const before = JSON.stringify({ openapi: "3.0.3", paths: { "/pagos": { post: {}, delete: {} } } });
const after = `openapi: 3.1.0
paths:
  /pagos:
    post:
      requestBody:
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/Pago'
    get: {}
components:
  schemas:
    Pago:
      allOf:
        - required: [divisa]
`;

it("detecta la baja y el requisito, y encuentra pruebas por etiqueta exacta", () => {
  const changes = compareContracts(before, after);
  expect(changes).toEqual([
    { operation: "POST /pagos", risk: true, reason: "Nuevo requisito · application/json · divisa" },
    { operation: "DELETE /pagos", risk: true, reason: "Operación eliminada" },
    { operation: "GET /pagos", risk: false, reason: "Operación nueva" },
  ]);
  const card = { operations: ["POST /pagos"], tests: [{ name: "testPago" }] } as Card;
  expect(matchingCards([card], changes[0].operation)).toEqual([card]);
  expect(matchingCards([card], "POST /pago")).toEqual([]);
  expect(compareContracts(after, after)).toEqual([]);
});

it("compara parámetros comunes y campos anidados", () => {
  const candidate = after.replace("    post:", "    parameters: [{in: header, name: id, required: true}]\n    post:")
    .replace("required: [divisa]", "properties: {cuenta: {required: [iban]}}");
  expect(compareContracts(after, candidate).map(c => c.reason)).toEqual([
    "Nuevo requisito · header · id", "Nuevo requisito · application/json · cuenta.iban", "Nuevo requisito · header · id",
  ]);
});

it.each(["{}", "x".repeat(maxBytes + 1), after.replace("#/", "https://example.org/"),
  after.replace("required: [divisa]", "$ref: '#/components/schemas/Pago'"), after + "\npaths: {}"])(
  "rechaza contratos no admitidos", input => expect(() => compareContracts(before, input)).toThrow());

it("distingue falta de evaluación, dependencia y respaldo", () => {
  expect([0, 1, 2].map(n => dependency({ assessed: 2, independent: n } as Card))).toEqual([
    "Sin autonomía", "Una persona", "Con respaldo",
  ]);
  expect(dependency({ assessed: 0 } as Card)).toBe("Sin evaluar");
});
