"use client";

import { BaseEdge, type EdgeProps, Background, Controls, Handle, Position, ReactFlow, type NodeProps, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, ListTree, Map as MapIcon, Search, X } from "lucide-react";
import type { Graph, GraphNode } from "@/lib/api/types";
import { kindLabel } from "@/lib/kinds";
import { graphPage, indexGraph, toFlow } from "./graph-layout";
import styles from "./graph.module.css";

const kinds = { knowledge: "Ficha", domain: "Dominio", defect: "Defecto" };
const relations = { pertenece: "Dominio", documenta: "Defecto documentado", tag: "Etiqueta compartida" };
type Entry = GraphNode & Record<string, unknown> & { selected: boolean; choose: (id: string) => void };

function EntryNode({ data }: NodeProps<Node<Entry>>) {
  return (
    <>
      <Handle type="source" position={Position.Left} id="out-left" />
      <Handle type="source" position={Position.Right} id="out-right" />
      <Handle type="target" position={Position.Left} id="in-left" />
      <Handle type="target" position={Position.Right} id="in-right" />
      <button type="button" className={styles.entry} data-kind={data.type} aria-pressed={data.selected}
        aria-label={kinds[data.type] + " · " + data.label} title={data.label} onClick={() => data.choose(data.id)}>
        <span className={styles.symbol} aria-hidden />
        <span>{data.type === "knowledge" && data.kind && <small>{kindLabel(data.kind)}</small>}
          <strong>{data.label}</strong></span>
      </button>
    </>
  );
}
// Una etiqueta compartida une fichas de la misma columna. La curva se separa
// del borde para que la relación se distinga de las líneas de documentación.
function TagEdge({ id, sourceX, sourceY, targetX, targetY, style }: EdgeProps) {
  const x = Math.max(sourceX, targetX) + Math.min(87, 30 + Math.abs(targetY - sourceY) / 5);
  return <BaseEdge id={id} style={style}
    path={`M${sourceX},${sourceY} C${x},${sourceY} ${x},${targetY} ${targetX},${targetY}`} />;
}
const edgeTypes = { tag: TagEdge };
const nodeTypes = { entry: EntryNode };
const narrow = () => window.matchMedia?.("(max-width: 1023px)");
function watchWidth(update: () => void) {
  const match = narrow();
  match?.addEventListener("change", update);
  return () => match?.removeEventListener("change", update);
}

export function KnowledgeGraphView({ graph, onNodeClick, onLineage, describeNote }: {
  graph: Graph;
  onLineage?: (id: string) => void;
  onNodeClick?: (id: string) => void;
  describeNote?: (id: string) => string;
}) {
  const status = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const [view, setView] = useState<"map" | "list">();
  const compact = useSyncExternalStore(watchWidth, () => narrow()?.matches ?? false, () => false);
  const map = view ? view === "map" : !compact;
  const index = useMemo(() => indexGraph(graph), [graph]);
  const focus = selected ? index.nodes.get(selected) : undefined;
  const slice = useMemo(() => graphPage(index, term, focus?.id ?? null, page), [index, term, focus, page]);
  const flow = useMemo(() => toFlow(slice.graph), [slice]);

  function choose(id: string) {
    // Al cambiar de subgrafo React Flow desmonta el botón que tenía el foco.
    status.current?.focus({ preventScroll: true });
    if (compact) status.current?.scrollIntoView?.({ block: "nearest" });
    setPage(0);
    setSelected(id === selected ? null : id);
    if (selected !== id) onNodeClick?.(id);
  }
  if (!graph.nodes.length) return <p>sin datos</p>;
  const nodes = flow.nodes.map(n => ({
    ...n, data: { ...n.data, selected: n.id === focus?.id, choose },
  }));
  const edges = flow.edges.map(e => ({
    ...e, type: e.label === "tag" ? "tag" : undefined, label: undefined, ariaLabel: relations[e.label as keyof typeof relations],
    style: { stroke: e.label === "documenta" ? "#d97c5d" : e.label === "tag" ? "#536789" : "#5477d8",
      strokeWidth: 1.65, strokeDasharray: e.label === "tag" ? "4 4" : undefined },
  }));
  const count = focus ? index.links.get(focus.id)?.size : slice.total;

  return <section aria-label="Grafo de conocimiento" className={styles.workspace}>
    <div className={styles.tools}>
      <label className={styles.search}>
        <Search size={16} aria-hidden />
        <input type="search" aria-label="Buscar en el grafo" placeholder="Buscar ficha, dominio o defecto"
          value={term} onChange={e => { setSelected(null); setPage(0); setTerm(e.target.value); }} />
      </label>
      <div role="group" aria-label="Vista del grafo" className={styles.switcher}>
        <button type="button" aria-pressed={map} onClick={() => setView("map")}><MapIcon size={16} /> Mapa</button>
        <button type="button" aria-pressed={!map} onClick={() => setView("list")}><ListTree size={16} /> Lista</button>
      </div>
    </div>
    <div ref={status} tabIndex={-1} aria-live="polite" className={styles.status}>
      {focus ? <>
        <button type="button" className={styles.clear} onClick={() => choose(focus.id)}><X size={14} /> Quitar foco</button>
        <strong>{focus.label}</strong>
        {focus.type === "knowledge" && describeNote && <span>{describeNote(focus.id)}</span>}
        <span>{count} {count === 1 ? "conexión" : "conexiones"}</span>
        {focus.type === "defect" && (onLineage
          ? <button className="font-bold text-primary" onClick={() => onLineage(focus.id)}>Ver linaje <ArrowUpRight size={14} /></button>
          : <Link href={`/app/defects?family=${encodeURIComponent(focus.id)}`}>Ver linaje <ArrowUpRight size={14} /></Link>)}
      </> : term.trim() ? <span>{slice.total} {slice.total === 1 ? "coincidencia" : "coincidencias"}</span> :
        <span>Elige un elemento para seguir sus conexiones. {map && edges.some(e => e.type === "tag") && "La línea discontinua indica una etiqueta compartida."}</span>}
      {slice.pages > 1 && <div className={styles.pager}>
        <button aria-label="Página anterior" disabled={!slice.current} onClick={() => setPage(slice.current - 1)}><ChevronLeft size={17} /></button>
        {slice.current + 1} / {slice.pages}
        <button aria-label="Página siguiente" disabled={slice.current === slice.pages - 1} onClick={() => setPage(slice.current + 1)}><ChevronRight size={17} /></button>
      </div>}
    </div>
    {!nodes.length ? <p className="p-6 text-sm">Prueba con otro nombre o borra la búsqueda.</p> : <>
      {map ? <div className={styles.map}>
        <div className={styles.legend}>
          {(["domain", "knowledge", "defect"] as const).map(type => <span key={type} data-kind={type}>
            <span className={styles.symbol} />{kinds[type]}
          </span>)}
        </div>
        <div className={styles.canvas}>
          <ReactFlow key={JSON.stringify(nodes.map(n => n.id))} nodes={nodes} edges={edges} fitView minZoom={0.05}
            nodesConnectable={false} nodesDraggable={false} nodesFocusable={false} edgesFocusable={false}
            elementsSelectable={false} nodeTypes={nodeTypes} edgeTypes={edgeTypes} zoomOnScroll={false}
            fitViewOptions={{ padding: 0.12, maxZoom: 1.12 }}>
            <Background gap={18} size={1.3} color="#c1d0f0" />
            <Controls showInteractive={false} orientation="horizontal" />
          </ReactFlow>
        </div>
      </div> : <ul className={styles.list}>
        {slice.graph.nodes.map(n => <li key={n.id}>
          <button type="button" data-kind={n.type} onClick={() => choose(n.id)} aria-pressed={focus?.id === n.id}>
            <span className={styles.symbol} aria-hidden />
            <span className="min-w-0">
              <small>{n.kind ? kindLabel(n.kind) : kinds[n.type]}</small>
              <strong className="block">{n.label}</strong>
              <span className="text-xs font-medium text-slate-600">{[...index.links.get(n.id)!]
                .slice(0, 3).map(id => index.nodes.get(id)?.label).join(" · ") || "Sin conexiones"}
                {index.links.get(n.id)!.size > 3 && ` · +${index.links.get(n.id)!.size - 3}`}</span>
            </span>
            <ChevronRight className="ml-auto shrink-0" size={16} aria-hidden />
          </button>
        </li>)}
      </ul>}
    </>}
  </section>;
}
