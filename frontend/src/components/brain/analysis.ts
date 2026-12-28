import type { KnowledgeReference } from "@/lib/api/types";

export type Card = KnowledgeReference & {
  kind: string; changed: string; critical: boolean; independent: number | null; assessed: number | null;
  operations: string[]; more: number;
  tests: { name: string; run: string | null; status: string | null }[];
};
export type Analysis = {
  cards: Card[]; team: boolean; truncated: boolean; partial: boolean;
  events: { id: string; at: string; revision: number; fields: string[] }[];
  release: null | {
    runs: { id: string; at: string }[]; gaps: string[]; stale: boolean; baseline: boolean;
    verdict: "stop" | "review" | "unknown" | "clear";
    counts: Record<string, number>; totals: Record<string, number>; total: number;
    changes: { name: string; status: string | null; before: string | null; kind: string }[];
  };
};

export function dependency(card: Card) {
  if (!card.assessed) return "Sin evaluar";
  if (!card.independent) return "Sin autonomía";
  return card.independent === 1 ? "Una persona" : "Con respaldo";
}

export function matchingCards(cards: Card[], operation: string) {
  return cards.filter(card => card.operations.includes(operation) ||
    card.tests.some(test => test.name === operation));
}

export function count(n: number, singular: string, plural = singular + "s") {
  return n + " " + (n === 1 ? singular : plural);
}
