// @vitest-environment jsdom
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));

vi.mock("@/lib/warmup", () => ({ WAKING_NOTICE_AFTER_MS: 3000, warmBackend: vi.fn(() => Promise.resolve("ready")) }));

import { warmBackend } from "@/lib/warmup";
import HomePage from "@/app/page";

afterEach(cleanup);

describe("HomePage (landing)", () => {
  it("muestra la tesis del producto en el titular", () => {
    render(<HomePage />);
    expect(
      screen.getByRole("heading", { name: /Cuando un consultor rota, el conocimiento se queda/i, level: 1 }),
    ).toBeInTheDocument();
  });

  it("ofrece las dos CTA: Entrar y Verificar un acta (sin cuenta)", () => {
    render(<HomePage />);
    expect(screen.getByRole("link", { name: /Entrar/i })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: /Verificar un acta/i })).toHaveAttribute(
      "href",
      "/verify",
    );
  });

  it("distingue el acceso a la demo del registro", () => {
    render(<HomePage />);
    expect(screen.getByRole("link", { name: "Explorar demo" })).toHaveAttribute("href", "/demo");
  });

  it("abre el sector elegido desde ambos accesos de la portada", () => {
    render(<HomePage />);
    for (const [sector, slug, execution] of [["Banca", "banca", "B-412"], ["Seguros", "seguros", "S-806"]]) {
      fireEvent.click(screen.getByRole("button", { name: sector }));
      expect(screen.getByText(execution)).toBeVisible();
      expect(screen.getByRole("link", { name: "Explorar demo" })).toHaveAttribute("href", "/demo#" + slug);
      expect(screen.getByRole("link", { name: /Investigar el caso/ })).toHaveAttribute("href", "/demo#" + slug);
    }
  });

  it("invita a probar: CTA «Crear cuenta» hacia el registro", () => {
    render(<HomePage />);
    expect(screen.getByRole("link", { name: /Crear cuenta/i })).toHaveAttribute("href", "/signup");
  });

  it("despierta el backend al cargar la landing", () => {
    render(<HomePage />);
    expect(warmBackend).toHaveBeenCalled();
  });

  it("presenta los tres pilares", () => {
    render(<HomePage />);
    expect(screen.getByText("Continuidad medida y firmada")).toBeInTheDocument();
    expect(screen.getByText("Memoria que se llena trabajando")).toBeInTheDocument();
    expect(screen.getByText("Se enchufa a tu CI")).toBeInTheDocument();
  });

  it("no vende ya 'Ollama / 0 € de API / on-premise' (copy obsoleto retirado)", () => {
    render(<HomePage />);
    expect(screen.queryByText(/Ollama/i)).toBeNull();
    expect(screen.queryByText(/on-premise/i)).toBeNull();
  });
});
