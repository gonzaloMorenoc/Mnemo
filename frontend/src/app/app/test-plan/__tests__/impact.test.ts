import { expect, it } from "vitest";
import type { RegressionReport } from "@/lib/api/types";
import { planText } from "../impact";

it("exporta solo las pruebas elegidas y distingue las rutas sin verificar", () => {
  const test = { name: "testPay", score: 65, matches: [], observed: true, sources: [], files: ["src/pay.ts"],
    weights: { name: 0, latest: 0, memory: 0, recurrence: 0, file: 65 },
    runs: 2, failures: 1, status: "pass" as const, last_run_id: "r2", last_failure_id: "r1", last_seen: "2026-12-01" };
  const report: RegressionReport = {
    project: "checkout", matched: 2, partial: true, observed: 2, unlinked: [], unlinked_count: 0,
    impact: { total: 1, failing: 0, direct: 1, unverified: 1, counts: { unlinked: 1, declared: 0, executed: 0 },
      paths: [{ path: "src/tax.ts", state: "unlinked", linked: 0, executed: 0, tests: [] }] },
    recommendations: [test, { ...test, name: "testOmitida" }],
  };
  const plan = planText(report, [test]);
  expect(plan).toContain("[ ] testPay");
  expect(plan).toContain("1 fallo en 2 ejecuciones");
  expect(plan).toContain("Último fallo · r1");
  expect(plan).toContain("Sin vínculo · src/tax.ts");
  expect(plan).toContain("Historial parcial");
  expect(plan).not.toContain("testOmitida");
});
