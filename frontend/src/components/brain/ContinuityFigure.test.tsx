// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it } from "vitest";
import { ContinuityFigure } from "./ContinuityFigure";

it("permite recorrer las cuatro dimensiones y volver al conjunto", () => {
  render(<ContinuityFigure />);
  const layers = screen.getAllByRole("button");
  expect(layers).toHaveLength(4);
  for (const layer of layers) {
    fireEvent.click(layer);
    expect(screen.getAllByRole("button", { pressed: true })).toEqual([layer]);
  }
  expect(screen.getByText(/Qué evidencia respalda/)).toBeInTheDocument();
  fireEvent.click(layers[3]);
  expect(screen.getByText(/Elige una capa/)).toBeInTheDocument();
});
