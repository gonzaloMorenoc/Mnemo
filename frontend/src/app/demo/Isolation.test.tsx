// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppProviders } from "@/components/providers/app-providers";
import { Demo } from "./Demo";

const route = vi.hoisted(() => ({ path: "/demo" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.path }));
vi.mock("@/components/providers/auth-provider", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <div data-testid="session">{children}</div>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("mantiene la demo fuera de la sesión y recupera el proveedor al salir", () => {
  vi.stubGlobal("fetch", vi.fn());
  const view = render(<AppProviders><Demo /></AppProviders>);
  expect(screen.getByText("Dos reembolsos.")).toBeVisible();
  expect(screen.queryByTestId("session")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();

  route.path = "/signup";
  view.rerender(<AppProviders>Registro</AppProviders>);
  expect(screen.getByTestId("session")).toHaveTextContent("Registro");
  route.path = "/demo";
  view.rerender(<AppProviders><Demo /></AppProviders>);
  expect(screen.queryByTestId("session")).toBeNull();
});
