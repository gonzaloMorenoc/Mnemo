import { expect, test } from "@playwright/test";

test("la visita sin registro funciona solo con recursos estáticos", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const unexpected: string[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    const asset = url.pathname.startsWith("/_next/static/") ||
      ["image", "font", "stylesheet"].includes(request.resourceType());
    const demo = request.isNavigationRequest() && url.pathname === "/demo";
    if (url.origin === origin && request.method() === "GET" && (asset || demo)) {
      return route.continue();
    }
    unexpected.push(`${request.method()} ${url.origin}${url.pathname}`);
    return route.abort();
  });

  await page.goto("/demo");
  const button = (name: RegExp) => page.getByRole("button", { name });
  await button(/Visita guiada/).click();
  await button(/Explorar el grafo/).click();
  await button(/Ver el defecto/).click();
  await button(/Revisar W-217/).click();
  await button(/Simular ticket/).click();
  await expect(page.getByRole("status")).toContainText("W-217");
  await button(/Ver corrección web/).click();
  await button(/Ver acta/).click();
  await expect(page.getByText(/sin firma ni validez/)).toBeVisible();
  await button(/Ensayar el relevo/).click();
  await button(/Consultar el movimiento/).click();
  await expect(page.getByText("Relevo superado")).toBeVisible();
  await button(/Reiniciar demo/).click();
  await expect(button(/Visita guiada/)).toBeVisible();
  expect(unexpected).toEqual([]);
});

test("en móvil el detalle queda a la vista y los tickets se conservan al volver", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/demo#ejecucion/M-094");
  await expect(page.getByText("Informe incompleto")).toBeVisible();
  await page.getByRole("button", { name: /M-092/ }).click();
  const detail = page.getByRole("region", { name: "Detalle de la ejecución" });
  await expect(detail).toContainText("M-092");
  await expect(detail.getByRole("heading")).toBeInViewport();
  await detail.getByRole("button", { name: /Simular ticket/ }).click();
  await page.getByRole("button", { name: /W-217/ }).click();
  await expect(detail.getByRole("button", { name: /Simular ticket/ })).toBeVisible();
  await page.goBack();
  await expect(detail.getByRole("status")).toContainText("M-092");
});
