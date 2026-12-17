// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "t" }),
}));

vi.mock("@/components/providers/org-provider", () => ({
  useActiveOrg: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/lib/api/endpoints", () => ({
  listProjects: vi.fn(),
  listContinuityProjects: vi.fn(),
  getContinuity: vi.fn(),
  emitHandover: vi.fn(),
  getLatestHandover: vi.fn(),
}));

import { ProjectProvider } from "@/components/providers/project-provider";
import { useActiveOrg } from "@/components/providers/org-provider";
import {
  emitHandover,
  getContinuity,
  getLatestHandover,
  listProjects,
  listContinuityProjects,
} from "@/lib/api/endpoints";
import ContinuityPage from "@/app/app/continuity/page";

const INDICE_50 = {
  score: 50,
  dimensions: [
    { key: "memoria_defectos", label: "Memoria de defectos", num: 1, den: 2, ratio: 0.5, weight: 0.35 },
    { key: "razon_etiquetas", label: "El porqué de las etiquetas", num: 1, den: 2, ratio: 0.5, weight: 0.25 },
    { key: "oficio", label: "Oficio del proyecto", num: 2, den: 4, ratio: 0.5, weight: 0.25 },
    { key: "reglas_respaldadas", label: "Reglas con respaldo", num: 1, den: 2, ratio: 0.5, weight: 0.15 },
  ],
  inventario: {},
};

function setup(role: string, indice: unknown = INDICE_50,
               projects: string[] = ["checkout-suite"], withSelector = false) {
  (useActiveOrg as ReturnType<typeof vi.fn>).mockReturnValue({
    orgs: [{ id: "o1", name: "Org", role }],
    activeOrgId: "o1",
    isLoading: false,
    setActiveOrgId: vi.fn(),
  });
  (listContinuityProjects as ReturnType<typeof vi.fn>).mockResolvedValue({ projects });
  (getContinuity as ReturnType<typeof vi.fn>).mockResolvedValue(indice);
  // 404 = todavía no hay actas para este proyecto, no un error
  (getLatestHandover as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("404"));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      {withSelector ? <ProjectProvider><ContinuityPage /></ProjectProvider> : <ContinuityPage />}
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/app/continuity");
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe("Continuidad", () => {
  it("pinta el score y las cuatro dimensiones con sus cuentas", async () => {
    setup("owner");
    expect((await screen.findAllByText("50")).length).toBeGreaterThan(0);
    expect(screen.getByText("Memoria de defectos")).toBeInTheDocument();
    expect(screen.getByText("Oficio del proyecto")).toBeInTheDocument();
    expect(screen.getAllByText("1 / 2").length).toBeGreaterThan(0);
    expect(screen.getByText("2 / 4")).toBeInTheDocument();
  });

  it("muestra «sin datos suficientes» cuando el score es null", async () => {
    setup("owner", { ...INDICE_50, score: null });
    expect(await screen.findByText(/sin datos suficientes/i)).toBeInTheDocument();
  });

  it("una dimensión sin denominador se marca como sin datos, no como 0", async () => {
    setup("owner", {
      ...INDICE_50,
      dimensions: [
        { key: "oficio", label: "Oficio del proyecto", num: 0, den: 0, ratio: null, weight: 0.25 },
      ],
    });
    // Y dice por qué no penaliza: una parte sin datos no cuenta en el índice.
    expect(await screen.findByText("sin datos · no cuenta en el índice")).toBeInTheDocument();
  });

  it("un fallo al cargar muestra el error, no «no hay proyectos»", async () => {
    (useActiveOrg as ReturnType<typeof vi.fn>).mockReturnValue({
      orgs: [{ id: "o1", name: "Org", role: "owner" }],
      activeOrgId: "o1",
      isLoading: false,
      setActiveOrgId: vi.fn(),
    });
    (listContinuityProjects as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("HTTP 502"),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ContinuityPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/no se pudo cargar la continuidad/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reintentar/i })).toBeInTheDocument();
    expect(screen.queryByText(/todavía no hay proyectos/i)).not.toBeInTheDocument();
  });

  it("sin proyectos, el vacío trae salidas: subir un informe y añadir conocimiento", async () => {
    setup("owner", INDICE_50, []);
    expect(await screen.findByText(/todavía no hay proyectos/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Subir un informe/ })).toHaveAttribute("href", "/app/autopilot");
    expect(screen.getByRole("link", { name: /Añadir conocimiento/ })).toHaveAttribute(
      "href",
      "/app/knowledge?tab=capturar",
    );
  });

  it("el botón de emitir se deshabilita sin rol owner/admin", async () => {
    setup("member");
    const btn = await screen.findByRole("button", { name: /emitir acta de traspaso/i });
    expect(btn).toBeDisabled();
    // El motivo se ve (un title no aparece en el móvil) y sin jerga de roles.
    expect(screen.getByText("Solo un administrador de la organización puede emitir el acta.")).toBeInTheDocument();
  });

  it("con rol owner el botón está disponible una vez cargado el proyecto", async () => {
    setup("owner");
    // Esperar al índice: hasta que la lista de proyectos resuelve no hay proyecto
    // activo, y emitir un acta «de nada» no tendría sentido.
    await screen.findByText("50");
    expect(
      screen.getByRole("button", { name: /emitir acta de traspaso/i }),
    ).toBeEnabled();
  });

  it("el enlace de verificación lleva el prefijo que /verify exige (#v1.)", async () => {
    // Sin él, /verify abría el formulario vacío: ni sello ni error (el Acto 2 de la demo).
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    setup("owner");
    (getLatestHandover as ReturnType<typeof vi.fn>).mockResolvedValue({
      score: 95, project: "checkout-suite", created_at: "2026-10-01T10:00:00Z",
      canonical_json: {}, signature: "s", share: "BLOB",
    });
    fireEvent.click(await screen.findByRole("button", { name: "Copiar enlace de verificación" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0][0]).toMatch(/\/verify#v1\.BLOB$/);
  });

  it("?project= en la URL elige el proyecto con el que abre", async () => {
    window.history.replaceState({}, "", "/app/continuity?project=checkout-suite");
    setup("owner", INDICE_50, ["api-pagos", "checkout-suite"]);
    // El detalle abre en el proyecto del enlace, no en el primero alfabético.
    expect(await screen.findByText("Índice de continuidad · checkout-suite")).toBeInTheDocument();
    window.history.replaceState({}, "", "/app/continuity");
  });

  it("respeta el enlace del panel y sincroniza la cabecera con la fila elegida", async () => {
    window.localStorage.setItem("mnemo.activeProject.o1", "api");
    window.history.replaceState({}, "", "/app/continuity?project=web");
    (listProjects as ReturnType<typeof vi.fn>).mockResolvedValue([{ key: "api" }, { key: "web" }]);
    setup("owner", INDICE_50, ["api", "web"], true);
    expect(await screen.findByText("Índice de continuidad · web")).toBeInTheDocument();
    expect(window.localStorage.getItem("mnemo.activeProject.o1")).toBe("web");
    fireEvent.click(screen.getByRole("button", { name: /api/ }));
    expect(await screen.findByText("Índice de continuidad · api")).toBeInTheDocument();
    expect(window.localStorage.getItem("mnemo.activeProject.o1")).toBe("api");
    expect(window.location.search).toBe("?project=api");
  });

  it("explica por qué falta el índice si el proyecto del enlace está fuera del mapa", async () => {
    window.history.replaceState({}, "", "/app/continuity?project=sin-actividad");
    setup("owner");
    expect(await screen.findByText(/aún no tiene datos de continuidad/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /emitir acta de traspaso/i })).toBeDisabled();
  });

  it("si falla el índice, lo dice y ofrece reintentar (no un esqueleto eterno)", async () => {
    setup("owner");
    (getContinuity as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("boom"));
    expect(await screen.findByText(/No se pudo calcular el índice/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });

  it("el detalle dice la banda de riesgo y la diferencia con la última acta", async () => {
    setup("owner");
    (getLatestHandover as ReturnType<typeof vi.fn>).mockResolvedValue({
      score: 30, project: "checkout-suite", created_at: "2026-10-01T10:00:00Z",
      canonical_json: {}, signature: "s", share: "BLOB",
    });
    expect(await screen.findByText("+20 desde la última acta")).toBeInTheDocument();
    expect(screen.getAllByText("Riesgo medio").length).toBeGreaterThan(0);
    expect(screen.getByText(/Hay huecos que se irían con la persona/)).toBeInTheDocument();
  });

  it("al emitir, el acta lleva quién se va y quién llega", async () => {
    setup("owner");
    (emitHandover as ReturnType<typeof vi.fn>).mockResolvedValue({ score: 50 });
    fireEvent.change(await screen.findByLabelText("Quién se va"), { target: { value: "María" } });
    fireEvent.change(screen.getByLabelText("Quién llega"), { target: { value: "Pablo" } });
    fireEvent.click(screen.getByRole("button", { name: /emitir acta de traspaso/i }));
    await waitFor(() => expect(emitHandover).toHaveBeenCalled());
    expect((emitHandover as ReturnType<typeof vi.fn>).mock.calls[0].slice(1))
      .toEqual(["o1", "checkout-suite", "María", "Pablo"]);
  });

  it("la última acta dice si lo depositado sigue intacto", async () => {
    setup("owner");
    (getLatestHandover as ReturnType<typeof vi.fn>).mockResolvedValue({
      score: 50, project: "checkout-suite", created_at: "2026-10-01T10:00:00Z",
      canonical_json: {}, signature: "s", share: "BLOB",
      integridad: { intacto: false, n_acta: 23, n_actual: 21 },
    });
    expect(await screen.findByText(/ha cambiado desde el acta/i)).toBeInTheDocument();
    expect(screen.getByText(/23 → 21/)).toBeInTheDocument();
  });
});
