import { defineConfig, devices } from "@playwright/test";

/**
 * E2E del recorrido de la demo (docs/demo/guion.md) contra un despliegue real.
 * Por defecto, producción: lo que importa es que la demo funcione donde la ve el
 * jurado. E2E_BASE_URL apunta a un preview o a `next start` local.
 */
const localDemo = process.env.E2E_LOCAL_DEMO === "1";
const staticDir = process.env.DEMO_STATIC_DIR;
const localURL = "http://127.0.0.1:3217";

export default defineConfig({
  ...(localDemo && {
    testMatch: "**/public-demo.spec.ts",
    webServer: [{
      command: "npm run start -- -H 127.0.0.1 -p 3217",
      url: localURL + "/demo",
      reuseExistingServer: false,
      timeout: 60_000,
    }, ...(staticDir ? [{
      command: "python3 -m http.server 3218 --bind 127.0.0.1",
      cwd: staticDir,
      url: "http://127.0.0.1:3218/",
      reuseExistingServer: false,
    }] : [])],
  }),
  testDir: "./e2e",
  // El backend de la demo duerme en plan gratuito: la primera petición puede tardar.
  timeout: 120_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: localDemo ? localURL : process.env.E2E_BASE_URL ?? "https://mnemo-beta-one.vercel.app",
    locale: "es-ES",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
