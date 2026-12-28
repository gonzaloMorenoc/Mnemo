// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/providers/auth-provider", () => ({
  useAuth: () => ({ accessToken: "tok" }),
}));

let mockProject = "";
vi.mock("@/components/providers/project-provider", () => ({
  useActiveProject: () => ({ activeProject: mockProject }),
}));

const mockActiveOrg: { value: string | null; isLoading: boolean } = { value: "o1", isLoading: false };

vi.mock("@/components/providers/org-provider", () => ({
  useActiveOrg: () => ({
    activeOrgId: mockActiveOrg.value,
    isLoading: mockActiveOrg.isLoading,
    orgs: mockActiveOrg.value
      ? [{ id: "o1", name: "Test Org", join_code: "ABC", role: "owner", created_at: null }]
      : [],
    setActiveOrgId: vi.fn(),
  }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@/lib/api/endpoints", () => ({
  recommendRegression: vi.fn(),
  generateTestPlan: vi.fn(),
  exportTestPlanXray: vi.fn(),
  generatePlaywrightTest: vi.fn(),
  openAutomationPr: vi.fn(),
}));

import { recommendRegression, generateTestPlan, exportTestPlanXray, generatePlaywrightTest, openAutomationPr } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api/client";
import { toast } from "sonner";
import TestPlanPage from "@/app/app/test-plan/page";

afterEach(() => {
  vi.clearAllMocks();
  cleanup();
  mockProject = "";
  mockActiveOrg.value = "o1"; // reset to default org
  mockActiveOrg.isLoading = false;
});

function renderWithClient(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const MOCK_PLAN = {
  summary: "QA plan for checkout",
  systems: ["web", "api"],
  risks: ["payment failure"],
  preconditions: ["user logged in"],
  test_data: ["card 4242424242424242"],
  cases: [
    {
      title: "Happy path checkout",
      level: "integration",
      priority: "high",
      automatable: true,
      steps: ["add item to cart", "checkout"],
      expected: "order confirmed",
    },
  ],
  gaps: ["no mobile coverage"],
  open_questions: ["what about 3DS?"],
  citations: ["HU-42"],
};

const MOCK_RESULT = { plan: MOCK_PLAN, citations: ["HU-42"] };

describe("TestPlanPage — generación desde textarea", () => {
  it("llama a generateTestPlan con el FormData incluyendo hu_text y case_format, y renderiza el plan con summary, caso y cita", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);

    renderWithClient(<TestPlanPage />);

    // Select "Texto" mode (default) — the textarea should already be visible
    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "Como usuario quiero pagar" } });

    // Click Generar
    const genBtn = screen.getByRole("button", { name: /^Generar$/i });
    fireEvent.click(genBtn);

    await waitFor(() => {
      expect(generateTestPlan).toHaveBeenCalledWith(
        "tok",
        expect.any(FormData),
      );
    });

    const [, form] = (generateTestPlan as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(form.get("org_id")).toBe("o1");
    expect(form.get("case_format")).toBe("steps");
    expect(form.get("hu_text")).toBe("Como usuario quiero pagar");

    // Plan rendered
    expect(await screen.findByDisplayValue("QA plan for checkout")).toBeInTheDocument();
    expect(screen.getByText("Happy path checkout")).toBeInTheDocument();
    expect(screen.getByText("· HU-42")).toBeInTheDocument();
  });
});

describe("TestPlanPage — editar campo y Re-generar", () => {
  it("tras editar el resumen, Re-generar vuelve a llamar generateTestPlan y actualiza el plan", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);

    renderWithClient(<TestPlanPage />);

    // Generate first
    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "HU original" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));

    await waitFor(() => expect(generateTestPlan).toHaveBeenCalledTimes(1));
    expect(await screen.findByDisplayValue("QA plan for checkout")).toBeInTheDocument();

    // Edit the summary
    const summaryField = screen.getByDisplayValue("QA plan for checkout");
    fireEvent.change(summaryField, { target: { value: "Resumen modificado" } });
    expect(screen.getByDisplayValue("Resumen modificado")).toBeInTheDocument();

    // Re-generate (the plan result resets back to the mock)
    const regenBtn = screen.getByRole("button", { name: /re-generar/i });
    fireEvent.click(regenBtn);

    await waitFor(() => expect(generateTestPlan).toHaveBeenCalledTimes(2));
    // After re-generate the summary should be reset to mock value
    expect(await screen.findByDisplayValue("QA plan for checkout")).toBeInTheDocument();
  });
});

describe("TestPlanPage — Xray sin integración (por defecto)", () => {
  async function generarPlan() {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);
    renderWithClient(<TestPlanPage />);
    fireEvent.change(screen.getByPlaceholderText(/pega aquí la historia/i), { target: { value: "HU" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));
    await screen.findByText("Happy path checkout");
  }

  it("el botón está deshabilitado y explica por qué; Markdown es la acción principal", async () => {
    await generarPlan();
    const xrayBtn = screen.getByRole("button", { name: /importar a jira/i });
    expect(xrayBtn).toBeDisabled();
    expect(xrayBtn).toHaveAccessibleDescription(/todavía no se puede configurar/i);
    fireEvent.click(xrayBtn);
    expect(exportTestPlanXray).not.toHaveBeenCalled();
  });
});

describe("TestPlanPage — importar a Jira (Xray)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_XRAY_EXPORT_ENABLED", "true");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("llama a exportTestPlanXray y muestra toast con las keys retornadas", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);
    (exportTestPlanXray as ReturnType<typeof vi.fn>).mockResolvedValue({ keys: ["TC-1", "XR-10001"] });

    renderWithClient(<TestPlanPage />);

    // First generate the plan
    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "HU de prueba" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));

    await waitFor(() => expect(generateTestPlan).toHaveBeenCalled());
    await screen.findByText("Happy path checkout");

    // Click Importar a Jira (Xray)
    const xrayBtn = screen.getByRole("button", { name: /importar a jira/i });
    fireEvent.click(xrayBtn);

    await waitFor(() => {
      expect(exportTestPlanXray).toHaveBeenCalledWith(
        "tok",
        expect.objectContaining({
          org_id: "o1",
          case_format: "steps",
        }),
      );
    });

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("TC-1"));
    });
  });

  // I3: 503 ApiClientError → mensaje HONESTO (Xray no configurable aún; "configura Jira" no lo desbloquea)
  it("I3 — muestra un mensaje honesto cuando exportTestPlanXray falla con ApiClientError 503", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);
    (exportTestPlanXray as ReturnType<typeof vi.fn>).mockRejectedValue(
      new ApiClientError("Xray integration not configured", 503),
    );

    renderWithClient(<TestPlanPage />);

    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "HU fallida" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));

    await waitFor(() => expect(generateTestPlan).toHaveBeenCalled());
    await screen.findByText("Happy path checkout");

    fireEvent.click(screen.getByRole("button", { name: /importar a jira/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("La exportación a Xray aún no está disponible en esta organización.");
    });
    // Tras un 503 el botón no vuelve a invitar a un clic que siempre falla.
    await waitFor(() => expect(screen.getByRole("button", { name: /importar a jira/i })).toBeDisabled());
  });

  // I3: non-503 error shows real error message, not "Configura Jira en Integraciones para exportar a Xray"
  it("I3 — muestra el mensaje real cuando exportTestPlanXray falla con error no-503", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);
    (exportTestPlanXray as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("Red no disponible"),
    );

    renderWithClient(<TestPlanPage />);

    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "HU fallida no-503" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));

    await waitFor(() => expect(generateTestPlan).toHaveBeenCalled());
    await screen.findByText("Happy path checkout");

    fireEvent.click(screen.getByRole("button", { name: /importar a jira/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Red no disponible");
    });
    expect(toast.error).not.toHaveBeenCalledWith("Configura Jira en Integraciones para exportar a Xray");
  });
});

describe("TestPlanPage — generar falla sin romper la página", () => {
  it("muestra toast.error si generateTestPlan rechaza, y la página sigue operativa", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("Error de red"));

    renderWithClient(<TestPlanPage />);

    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "HU con error" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Error de red");
    });

    // Page is still rendered — generate button still visible
    expect(screen.getByRole("button", { name: /^Generar$/i })).toBeInTheDocument();
  });
});

describe("TestPlanPage — empty state sin organización", () => {
  it("muestra mensaje de selecciona organización cuando no hay activeOrgId", () => {
    mockActiveOrg.value = null;

    renderWithClient(<TestPlanPage />);

    expect(screen.getByText(/selecciona una organización para generar/i)).toBeInTheDocument();
    // The form inputs are NOT present when no org
    expect(screen.queryByPlaceholderText(/pega aquí la historia/i)).not.toBeInTheDocument();
  });

  // I2: while orgs load, should show loading state instead of "Selecciona organización"
  it("I2 — no muestra empty state de org mientras isLoading=true", () => {
    mockActiveOrg.value = "";
    mockActiveOrg.isLoading = true;

    renderWithClient(<TestPlanPage />);

    expect(screen.queryByText(/selecciona una organización para generar/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("test-plan-loading-skeleton")).toBeInTheDocument();
  });
});

describe("TestPlanPage — Exportar Markdown", () => {
  const mockCreateObjectURL = vi.fn().mockReturnValue("blob:fake");
  const mockRevokeObjectURL = vi.fn();
  const mockClick = vi.fn();

  beforeAll(() => {
    global.URL.createObjectURL = mockCreateObjectURL;
    global.URL.revokeObjectURL = mockRevokeObjectURL;
  });

  it("llama a URL.createObjectURL con un Blob y luego a URL.revokeObjectURL al pulsar Exportar Markdown", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);

    const actualCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "a") {
        const a = actualCreateElement(tag) as HTMLAnchorElement;
        a.click = mockClick;
        return a;
      }
      return actualCreateElement(tag);
    });

    renderWithClient(<TestPlanPage />);

    // Generate a plan first
    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "Como usuario quiero exportar" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));

    await waitFor(() => expect(generateTestPlan).toHaveBeenCalled());
    await screen.findByText("Happy path checkout");

    // Click Exportar Markdown
    const exportBtn = screen.getByRole("button", { name: /exportar markdown/i });
    fireEvent.click(exportBtn);

    expect(mockCreateObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(mockRevokeObjectURL).toHaveBeenCalled();
  });

  // I4: anchor appended to and removed from DOM, then click() called
  it("I4 — el anchor de descarga se añade al DOM, se pulsa y se elimina (Exportar Markdown)", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);

    // Track which anchor elements were appended and removed
    const appendedAnchors: HTMLElement[] = [];
    const removedAnchors: HTMLElement[] = [];
    const realAppendChild = document.body.appendChild.bind(document.body);
    const realRemoveChild = document.body.removeChild.bind(document.body);

    const actualCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "a") {
        const a = actualCreateElement(tag) as HTMLAnchorElement;
        a.click = mockClick;
        return a;
      }
      return actualCreateElement(tag);
    });
    vi.spyOn(document.body, "appendChild").mockImplementation((node) => {
      if (node instanceof HTMLAnchorElement) appendedAnchors.push(node);
      return realAppendChild(node);
    });
    vi.spyOn(document.body, "removeChild").mockImplementation((node) => {
      if (node instanceof HTMLAnchorElement) removedAnchors.push(node);
      return realRemoveChild(node);
    });

    renderWithClient(<TestPlanPage />);

    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "I4 markdown" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));
    await waitFor(() => expect(generateTestPlan).toHaveBeenCalled());
    await screen.findByText("Happy path checkout");

    fireEvent.click(screen.getByRole("button", { name: /exportar markdown/i }));

    expect(appendedAnchors.length).toBeGreaterThan(0);
    expect(mockClick).toHaveBeenCalled();
    expect(removedAnchors.length).toBeGreaterThan(0);
  });
});

// ── Playwright generation ────────────────────────────────────────────────────

const MOCK_GENERATED_TEST = {
  code: "import { test, expect } from '@playwright/test';\ntest('happy path checkout', async ({ page }) => {});",
  filename: "happy-path-checkout.spec.ts",
  notes: "Generated by Mnemo automation agent",
};

async function renderWithPlan() {
  (generateTestPlan as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_RESULT);
  renderWithClient(<TestPlanPage />);
  const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
  fireEvent.change(textarea, { target: { value: "HU playwright" } });
  fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));
  await waitFor(() => expect(generateTestPlan).toHaveBeenCalled());
  await screen.findByText("Happy path checkout");
}

describe("TestPlanPage — Generar test Playwright por caso", () => {
  it("llama a generatePlaywrightTest con org_id del contexto", async () => {
    (generatePlaywrightTest as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GENERATED_TEST);

    await renderWithPlan();

    fireEvent.click(screen.getByRole("button", { name: /generar test playwright/i }));

    await waitFor(() => {
      expect(generatePlaywrightTest).toHaveBeenCalledWith(
        "tok",
        expect.objectContaining({
          org_id: "o1",
          case: expect.objectContaining({ title: "Happy path checkout" }),
        }),
      );
    });
  });

  it("llama a generatePlaywrightTest con el caso, org_id y style_sample, y muestra el código", async () => {
    (generatePlaywrightTest as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GENERATED_TEST);

    await renderWithPlan();

    // Set style sample
    const styleSampleTextarea = screen.getByPlaceholderText(/pega aquí un test playwright de referencia/i);
    fireEvent.change(styleSampleTextarea, { target: { value: "test('ref', async () => {})" } });

    // Click "Generar test Playwright" for the case
    const genBtn = screen.getByRole("button", { name: /generar test playwright/i });
    fireEvent.click(genBtn);

    await waitFor(() => {
      expect(generatePlaywrightTest).toHaveBeenCalledWith(
        "tok",
        expect.objectContaining({
          org_id: "o1",
          case: expect.objectContaining({ title: "Happy path checkout" }),
          style_sample: "test('ref', async () => {})",
        }),
      );
    });

    // Generated code is shown
    expect(await screen.findByText(/happy path checkout/i, { selector: "pre" })).toBeInTheDocument();
  });

  it("muestra el código generado y los botones Descargar y Abrir draft PR", async () => {
    (generatePlaywrightTest as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GENERATED_TEST);

    await renderWithPlan();

    fireEvent.click(screen.getByRole("button", { name: /generar test playwright/i }));

    await waitFor(() => expect(generatePlaywrightTest).toHaveBeenCalled());

    // Notes and code are shown
    expect(await screen.findByText("Generated by Mnemo automation agent")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /descargar/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /abrir draft pr/i })).toBeInTheDocument();
  });

  it("llama a openAutomationPr y muestra toast.success con la pr_url", async () => {
    (generatePlaywrightTest as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GENERATED_TEST);
    (openAutomationPr as ReturnType<typeof vi.fn>).mockResolvedValue({
      pr_url: "https://github.com/org/repo/pull/42",
    });

    await renderWithPlan();

    fireEvent.click(screen.getByRole("button", { name: /generar test playwright/i }));
    await waitFor(() => expect(generatePlaywrightTest).toHaveBeenCalled());
    await screen.findByRole("button", { name: /abrir draft pr/i });

    fireEvent.click(screen.getByRole("button", { name: /abrir draft pr/i }));

    await waitFor(() => {
      expect(openAutomationPr).toHaveBeenCalledWith(
        "tok",
        expect.objectContaining({
          org_id: "o1",
          code: MOCK_GENERATED_TEST.code,
          filename: MOCK_GENERATED_TEST.filename,
        }),
      );
    });

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("https://github.com/org/repo/pull/42");
    });
  });

  it("muestra toast.error y no rompe la página cuando generatePlaywrightTest falla", async () => {
    (generatePlaywrightTest as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("Error de generación"),
    );

    await renderWithPlan();

    fireEvent.click(screen.getByRole("button", { name: /generar test playwright/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Error de generación");
    });

    // Page is still operational
    expect(screen.getByText("Happy path checkout")).toBeInTheDocument();
    expect(screen.queryByText(/generated by/i)).not.toBeInTheDocument();
  });

  it("muestra toast.error('Configura GitHub') cuando openAutomationPr rechaza con ApiClientError status 503 sin '503' en el mensaje", async () => {
    (generatePlaywrightTest as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GENERATED_TEST);
    (openAutomationPr as ReturnType<typeof vi.fn>).mockRejectedValue(
      new ApiClientError("GitHub integration not configured", 503),
    );

    await renderWithPlan();

    fireEvent.click(screen.getByRole("button", { name: /generar test playwright/i }));
    await waitFor(() => expect(generatePlaywrightTest).toHaveBeenCalled());
    await screen.findByRole("button", { name: /abrir draft pr/i });

    fireEvent.click(screen.getByRole("button", { name: /abrir draft pr/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Configura GitHub");
    });
  });
});

// ── C1: stale generated code reset on re-generate ────────────────────────────

const MOCK_PLAN_V2 = {
  ...MOCK_PLAN,
  summary: "Plan v2",
  cases: [
    {
      title: "Nuevo caso tras re-generar",
      level: "unit",
      priority: "low",
      automatable: false,
      steps: ["paso nuevo"],
      expected: "resultado nuevo",
    },
  ],
};

describe("TestPlanPage — C1: stale generated code reset", () => {
  it("C1 — tras re-generar el plan, el código Playwright generado del caso anterior ya no se muestra", async () => {
    (generateTestPlan as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(MOCK_RESULT)
      .mockResolvedValueOnce({ plan: MOCK_PLAN_V2, citations: [] });
    (generatePlaywrightTest as ReturnType<typeof vi.fn>).mockResolvedValue(MOCK_GENERATED_TEST);

    renderWithClient(<TestPlanPage />);

    const textarea = screen.getByPlaceholderText(/pega aquí la historia/i);
    fireEvent.change(textarea, { target: { value: "HU original" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));

    await waitFor(() => expect(generateTestPlan).toHaveBeenCalledTimes(1));
    await screen.findByText("Happy path checkout");

    // Generate Playwright code for the case
    fireEvent.click(screen.getByRole("button", { name: /generar test playwright/i }));
    await waitFor(() => expect(generatePlaywrightTest).toHaveBeenCalled());
    expect(await screen.findByText("Generated by Mnemo automation agent")).toBeInTheDocument();

    // Re-generate the plan (different cases)
    fireEvent.click(screen.getByRole("button", { name: /re-generar/i }));
    await waitFor(() => expect(generateTestPlan).toHaveBeenCalledTimes(2));
    await screen.findByText("Nuevo caso tras re-generar");

    // Old generated code should no longer be visible
    expect(screen.queryByText("Generated by Mnemo automation agent")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /descargar/i })).not.toBeInTheDocument();
  });
});

it("descarta el plan al cambiar de organización", async () => {
  vi.stubEnv("NEXT_PUBLIC_XRAY_EXPORT_ENABLED", "true");
  try {
    vi.mocked(generateTestPlan).mockResolvedValue(MOCK_RESULT as never);
    vi.mocked(exportTestPlanXray).mockResolvedValue({ keys: ["QA-1"] });
    const client = new QueryClient();
    const page = () => <QueryClientProvider client={client}><TestPlanPage /></QueryClientProvider>;
    const ui = render(page());
    fireEvent.change(screen.getByPlaceholderText(/pega aquí la historia/i), { target: { value: "HU del equipo A" } });
    fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));
    await screen.findByText("Happy path checkout");
    expect(vi.mocked(generateTestPlan).mock.calls[0][1].get("org_id")).toBe("o1");
    mockActiveOrg.value = "o2";
    ui.rerender(page());
    expect(screen.queryByText("Happy path checkout")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /importar a jira/i })).not.toBeInTheDocument();
    expect(exportTestPlanXray).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText(/pega aquí la historia/i)).toHaveValue("");
  } finally {
    mockActiveOrg.value = "o1";
    vi.unstubAllEnvs();
  }
});

it("envía el proyecto y descarta el plan al cambiarlo dentro de la organización", async () => {
  mockProject = "checkout";
  vi.mocked(generateTestPlan).mockResolvedValue(MOCK_RESULT as never);
  const client = new QueryClient();
  const page = () => <QueryClientProvider client={client}><TestPlanPage /></QueryClientProvider>;
  const ui = render(page());
  fireEvent.change(screen.getByPlaceholderText(/pega aquí la historia/i), { target: { value: "Pago" } });
  fireEvent.click(screen.getByRole("button", { name: /^Generar$/i }));
  await screen.findByText("Happy path checkout");
  expect(vi.mocked(generateTestPlan).mock.calls[0][1].get("project")).toBe("checkout");
  mockProject = "stock";
  ui.rerender(page());
  expect(screen.queryByText("Happy path checkout")).not.toBeInTheDocument();
  expect(screen.getByPlaceholderText(/pega aquí la historia/i)).toHaveValue("");
});


it("prioriza pruebas del proyecto, muestra evidencia y limpia los resultados al cambiar el diff", async () => {
  mockProject = "checkout";
  vi.mocked(recommendRegression).mockResolvedValue({
    project: mockProject, matched: 1, partial: true, observed: 1, unlinked: [], unlinked_count: 0,
    recommendations: [{ name: "testCard", score: 33, matches: ["card"], observed: true, sources: [],
      weights: { name: 18, latest: 15, memory: 0, recurrence: 0, file: 0 },
      runs: 2, failures: 1, status: "fail", last_run_id: "r1", last_seen: "2026-12-01" }],
  });
  const client = new QueryClient();
  const page = () => <QueryClientProvider client={client}><TestPlanPage /></QueryClientProvider>;
  const ui = render(page());
  fireEvent.change(screen.getByPlaceholderText(/pega aquí la historia/i), { target: { value: "Pago" } });
  fireEvent.click(screen.getByText("Priorizar regresión"));
  expect(screen.getByLabelText("Historia o cambio funcional")).toHaveValue("Pago");
  const diff = screen.getByLabelText("Rutas de archivos o diff de Git");
  fireEvent.change(diff, { target: { value: "src/card.ts" } });
  fireEvent.click(screen.getByText("Recomendar pruebas"));
  expect(await screen.findByText("1. testCard")).toBeInTheDocument();
  expect(recommendRegression).toHaveBeenCalledWith("tok", {
    org_id: "o1", project: "checkout", story: "Pago", changes: "src/card.ts", limit: 10,
  });
  expect(screen.getByText(/Historial parcial/)).toBeInTheDocument();
  expect(screen.getByText(/Último resultado \+15/)).toBeInTheDocument();
  fireEvent.change(diff, { target: { value: "src/stock.ts" } });
  expect(screen.queryByText("1. testCard")).not.toBeInTheDocument();
  mockProject = "stock";
  ui.rerender(page());
  fireEvent.click(screen.getByText("Priorizar regresión"));
  expect(screen.getByLabelText("Rutas de archivos o diff de Git")).toHaveValue("");
});

it("no recomienda sin proyecto activo", () => {
  renderWithClient(<TestPlanPage />);
  fireEvent.click(screen.getByText("Priorizar regresión"));
  expect(screen.getByText(/Selecciona un proyecto en la cabecera/)).toBeInTheDocument();
  expect(recommendRegression).not.toHaveBeenCalled();
});

it("distingue archivos sin vínculo, enlaza el fallo anterior y permite seleccionar el plan", async () => {
  mockProject = "checkout";
  vi.mocked(recommendRegression).mockResolvedValue({
    project: mockProject, matched: 1, partial: false, observed: 1, unlinked: [], unlinked_count: 0,
    impact: { total: 1, failing: 0, direct: 0, unverified: 0, counts: { unlinked: 1, declared: 0, executed: 0 },
      paths: [{ path: "src/pay.ts", state: "unlinked", linked: 0, executed: 0, tests: [] }] },
    recommendations: [{ name: "testPay", score: 18, matches: ["pay"], observed: true, sources: [],
      weights: { name: 18, latest: 0, memory: 0, recurrence: 0, file: 0 }, relation: "context",
      runs: 2, failures: 1, status: "pass", last_run_id: "r2", last_failure_id: "r&1", last_seen: "2026-12-01" }],
  });
  renderWithClient(<TestPlanPage />);
  fireEvent.click(screen.getByText("Priorizar regresión"));
  fireEvent.change(screen.getByLabelText("Rutas de archivos o diff de Git"), { target: { value: "src/pay.ts" } });
  fireEvent.click(screen.getByText("Recomendar pruebas"));
  expect(await screen.findByText("Sin vínculo")).toBeVisible();
  expect(screen.getByRole("link", { name: /Último fallo/ })).toHaveAttribute("href", "/app/autopilot?run=r%261");
  fireEvent.click(screen.getByLabelText("Incluir testPay"));
  expect(screen.getByText("Descargar plan")).toBeDisabled();
  fireEvent.click(screen.getByText("Seleccionar todas"));
  expect(screen.getByText("Descargar plan")).toBeEnabled();
});
