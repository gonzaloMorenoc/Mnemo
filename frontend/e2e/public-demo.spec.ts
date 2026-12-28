import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function guardDemo(page: Page, baseURL: string | undefined, path = "/demo") {
  const origin = new URL(baseURL!).origin;
  const unexpected: string[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    const asset = url.pathname.startsWith("/_next/static/") ||
      ["image", "font", "stylesheet"].includes(request.resourceType());
    const demo = request.isNavigationRequest() && url.pathname === path;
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
  await button(/Ver impacto/).click();
  await expect(page.getByRole("heading", { name: "Qué cambió en el proyecto" })).toBeVisible();
  await button(/Terminar visita/).click();
  await expect(button(/Visita guiada/)).toBeVisible();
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

  if (process.env.E2E_LOCAL_DEMO === "1" && process.env.DEMO_STATIC_DIR) {
    test(`mismo cierre e informe en aplicación y exportación · ${sector}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      const versions = [];
      for (const [origin, path] of [[baseURL!, "/demo"], ["http://127.0.0.1:3218", "/"]]) {
        const checkRequests = await guardDemo(page, origin, path);
        await page.goto(origin + path + "#" + sector + "/relevo");
        const commit = await page.locator('meta[name="mnemo-demo-commit"]').getAttribute("content");
        expect(commit).toMatch(/^[a-f0-9]{40}$/);
        if (process.env.GITHUB_SHA) expect(commit).toBe(process.env.GITHUB_SHA);
        await expect(page.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "true");
        await page.getByText(answer, { exact: false }).press("Enter");
        await page.getByRole("button", { name: "Consultar resultado" }).press("Enter");
        const heading = page.getByRole("heading", { name: "Qué cambió en el proyecto" });
        await expect(heading).toBeFocused();
        await expect(page.getByText("Relevo superado")).toBeVisible();
        await expect(page.getByText("Móvil sin confirmar", { exact: false })).toBeVisible();
        const text = await page.getByRole("main").innerText();
        const ready = page.waitForEvent("download");
        await page.getByRole("button", { name: /Descargar informe/ }).press("Enter");
        const file = await ready;
        const html = await readFile(await file.path(), "utf8");
        expect(file.suggestedFilename()).toBe("mnemo-ejemplo-" + sector + ".html");
        expect(html).toContain("Simulación · Datos ficticios");
        expect(html).not.toContain("/app/brain");
        await page.getByRole("button", { name: /Explorar el análisis/ }).press("Enter");
        await expect(page.getByRole("heading", { name: "¿Qué publicarías hoy?" })).toBeFocused();
        await page.getByText("Solo la web corregida").press("Enter");
        await expect(page.getByText("Decisión respaldada")).toBeVisible();
        await page.getByRole("button", { name: "OpenAPI" }).press("Enter");
        await page.getByRole("button", { name: "Comparar contratos" }).press("Enter");
        await expect(page.getByRole("status")).toContainText("Operación eliminada");
        await page.getByRole("checkbox").first().check();
        await expect(page.getByText("Plan de regresión · 1 de 3")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const analysis = await page.getByRole("main").innerText();
        versions.push({ commit, text, html, analysis });
        await page.getByRole("button", { name: /Impacto/ }).press("Enter");
        await page.getByText("Revisar " + run, { exact: false }).click();
        await expect(page.getByText("Entrega bloqueada")).toBeVisible();
        await page.goBack();
        await page.getByText("Ver evidencia · " + next).click();
        await expect(page.getByText("Regresión superada")).toBeVisible();
        await page.goBack();
        await page.reload();
        await expect(page.getByText("Decisión pendiente")).toBeVisible();
        await page.getByRole("link", { name: /^Probar / }).first().press("Enter");
        await expect(page.getByText("Seguir la pista")).toBeVisible();
        const title = page.getByRole("heading", { level: 1 });
        await expect(title).toBeFocused();
        await expect(title).toBeInViewport();
        checkRequests();
        await page.unroute("**/*");
      }
      expect(versions[1]).toEqual(versions[0]);
    });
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
