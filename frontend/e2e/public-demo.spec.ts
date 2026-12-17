import { expect, test, type Page } from "@playwright/test";

async function guardDemo(page: Page, baseURL: string | undefined) {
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

  return () => expect(unexpected).toEqual([]);
}

test("la visita sin registro funciona solo con recursos estáticos", async ({ page, baseURL }) => {
  const checkRequests = await guardDemo(page, baseURL);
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
  checkRequests();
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

for (const [sector, label, run, next, answer] of [
  ["comercio", "Comercio", "W-217", "W-218", "Consultar el movimiento"],
  ["banca", "Banca", "B-412", "B-413", "Dos firmas simultáneas"],
  ["seguros", "Seguros", "S-806", "S-807", "500 €, porque"],
]) {
  for (const mobile of [false, true]) {
    for (const link of ["Explorar demo", "Investigar el caso de " + sector]) {
      test(`portada de ${sector} · ${mobile ? "móvil" : "escritorio"} · ${link}`, async ({ page }) => {
        if (mobile) await page.setViewportSize({ width: 375, height: 667 });
        // La portada despierta el backend. La prueba local nunca necesita ese servicio.
        await page.route("**/api/health", route => route.fulfill({ json: { ok: true } }));
        await page.goto("/");
        const button = page.getByRole("button", { name: label, exact: true });
        // Cambiar primero de sector también comprueba el regreso al caso inicial.
        if (sector === "comercio") await page.getByRole("button", { name: "Banca" }).click();
        await button.click();
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByText(run, { exact: true })).toBeVisible();
        await page.getByRole("link", { name: link, exact: true }).click();
        await expect(page).toHaveURL(/\/demo(#.*)?$/);
        await expect(page.getByText("Ver " + run, { exact: true })).toBeVisible();
      });
    }
  }

  test(`acceso directo, relevo y cambio de sector en ${sector}`, async ({ page, baseURL }) => {
    const checkRequests = await guardDemo(page, baseURL);
    await page.goto("/demo#" + sector);
    await page.getByText("Ver " + run).click();
    await expect(page).toHaveURL(new RegExp("#" + sector + "/ejecucion/" + run + "$"));
    await page.reload();
    await page.getByText(/Simular ticket/).click();
    await page.getByText("Ver corrección web · " + next).click();
    await expect(page.getByText("Regresión superada")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("status")).toContainText(run);
    await page.getByText("Ver corrección web · " + next).click();
    await page.getByText("Ensayar el relevo").click();
    await page.getByText(answer, { exact: false }).click();
    await expect(page.getByText("Relevo superado")).toBeVisible();
    await page.getByText("Reiniciar demo").click();
    await expect(page.getByText("Ver " + run)).toBeVisible();
    await page.getByText("Ver " + run).click();
    await expect(page.getByText(/Simular ticket/)).toBeVisible();
    const commerce = sector === "comercio";
    await page.getByRole("link", { name: commerce ? "Banca" : "Comercio" }).click();
    await expect(page.getByText(commerce ? "Ver B-412" : "Ver W-217")).toBeVisible();
    await expect(page.getByText("Ver " + run)).toHaveCount(0);
    checkRequests();
  });
}
