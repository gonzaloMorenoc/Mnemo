import type { Edge, Node } from "@xyflow/react";
import type { Graph, GraphNode } from "@/lib/api/types";

export const PAGE_SIZE = 8;
const byName = (a: GraphNode, b: GraphNode) => a.label.localeCompare(b.label, "es") || a.id.localeCompare(b.id);

// Los servicios pueden devolver varias aristas para una misma pareja si
// comparten más de una etiqueta. El mapa representa la relación una sola vez.
export function indexGraph(graph: Graph) {
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const links = new Map(graph.nodes.map(n => [n.id, new Set<string>()]));
  const seen = new Set<string>();
  const edges = graph.edges.filter(e => {
    if (!nodes.has(e.source) || !nodes.has(e.target) || e.source === e.target) return false;
    const key = JSON.stringify([e.relation, ...[e.source, e.target].sort()]);
    if (seen.has(key)) return false;
    seen.add(key);
    links.get(e.source)!.add(e.target);
    links.get(e.target)!.add(e.source);
    return true;
  });
  const ordered = [...graph.nodes].sort((a, b) => (a.domain ?? "").localeCompare(b.domain ?? "", "es") || byName(a, b));
  return { nodes, links, ordered, edges };
}

// Admitir tildes omitidas al buscar desde teclados internacionales sin confundir ñ y n.
function searchable(value: string) {
  return value.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0301\u0308]/g, "").normalize("NFC");
}

export function graphPage(index: ReturnType<typeof indexGraph>, filter: string, focus: string | null, page: number) {
  const term = searchable(filter.trim());
  const { nodes, links, ordered, edges } = index;
  const neighbors = focus ? links.get(focus) : null;
  const matches = ordered.filter(n => neighbors ? neighbors.has(n.id) :
    term ? searchable(n.label).includes(term) : n.type === "knowledge" || !links.get(n.id)?.size);
  // Admitir también grafos de dominios y defectos sin fichas.
  const entries = !neighbors && !term && !matches.length ? ordered : matches;
  const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const items = entries.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const visible = new Set(items.map(n => n.id));
  if (focus && nodes.has(focus)) visible.add(focus);
  else {
    for (const n of items) {
      // Los dominios grandes se recorren al enfocarlos, sin reducir el texto de todas sus fichas.
      if (n.type === "knowledge") {
        for (const id of links.get(n.id) ?? []) if (nodes.get(id)?.type !== "knowledge") visible.add(id);
      }
    }
  }
  const graph = {
    nodes: ordered.filter(n => visible.has(n.id)),
    edges: edges.filter(e => visible.has(e.source) && visible.has(e.target)),
  };
  return { graph, pages, current, total: entries.length };
}

// Las fichas ordenadas por dominio son la columna central. Los extremos se
// alinean con el centro de sus conexiones y se separan si coinciden.
export function toFlow(graph: Graph): { nodes: Node[]; edges: Edge[] } {
  const { ordered, links, edges } = indexGraph(graph);
  const row = new Map<string, number>();
  ordered.filter(n => n.type === "knowledge").forEach((n, i) => row.set(n.id, i));
  const positions = new Map<string, { x: number; y: number }>();
  for (const [column, type] of ["domain", "knowledge", "defect"].entries()) {
    const group = ordered.filter(n => n.type === type).map(n => {
      const related = [...links.get(n.id)!].filter(id => row.has(id));
      const target = row.get(n.id) ?? (related.length
        ? related.reduce((sum, id) => sum + row.get(id)!, 0) / related.length
        : Math.max(0, (row.size - 1) / 2));
      return { n, target };
    }).sort((a, b) => a.target - b.target || byName(a.n, b.n));

    let previous = -1;
    for (const { n, target } of group) {
      previous = Math.max(previous + 1, target);
      positions.set(n.id, { x: [0, 282, 627][column], y: Math.round(previous * 78) });
    }
  }
  return {
    nodes: graph.nodes.map(n => ({
      id: n.id, type: "entry", position: positions.get(n.id)!, data: { ...n }, className: "node-" + n.type,
    })),
    edges: edges.map(e => ({
      id: JSON.stringify([e.source, e.target, e.relation]), source: e.source, target: e.target,
      sourceHandle: e.relation === "pertenece" ? "out-left" : "out-right",
      targetHandle: e.relation === "documenta" ? "in-left" : "in-right",
      label: e.relation,
    })),
  };
}
