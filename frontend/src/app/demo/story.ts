import type { Graph } from "@/lib/api/types";

export const projects = ["Checkout web", "Cartera móvil"];
export const families = [
  { title: "Reembolso duplicado", test: "partialRefund", category: "real",
    reason: "El banco registró dos abonos de 24 € para una única devolución de 24 €.",
    fix: "Conservar la clave de idempotencia al reintentar el abono." },
  { title: "Cupón intermitente", test: "applyVoucher", category: "flaky",
    reason: "Pasó al repetir el mismo commit. El descuento se pintó después de la aserción.",
    fix: "Esperar la confirmación del descuento antes de comprobar el total." },
  { title: "Banco inaccesible", test: "bankHandshake", category: "infra", reason: "",
    fix: "Restaurar el simulador bancario y repetir la suite completa." },
];

type Run = { id: string; project: number; date: string; total: number; failures: number[]; incomplete?: boolean };
export const runs: Run[] = [
  { id: "W-218", project: 0, date: "16 dic · 16:40", total: 121, failures: [] },
  { id: "W-217", project: 0, date: "16 dic · 10:15", total: 120, failures: [0, 1] },
  { id: "M-094", project: 1, date: "16 dic · 09:00", total: 18, failures: [2], incomplete: true },
  { id: "M-093", project: 1, date: "15 dic · 17:20", total: 86, failures: [0] },
  { id: "W-216", project: 0, date: "15 dic · 14:30", total: 120, failures: [0] },
  { id: "M-092", project: 1, date: "14 dic · 12:10", total: 86, failures: [0] },
];

type Note = { project: number; domain: string; kind: string; title: string; question: string; body: string; family?: number };
export const notes: Note[] = [
  { project: 0, domain: "Pagos", kind: "regla_negocio", family: 0, title: "Devolución parcial",
    question: "¿Cuánto se puede devolver?",
    body: "La suma de abonos nunca puede superar el cargo. Cada solicitud admite un solo abono." },
  { project: 0, domain: "Pagos", kind: "leccion", family: 0, title: "Reintento de devolución",
    question: "¿Qué debo comprobar si el banco no responde?",
    body: "Consulta primero el movimiento bancario. Si falta el abono, reintenta con la misma clave de idempotencia." },
  { project: 0, domain: "Pagos", kind: "dato_prueba", title: "Pedido de prueba",
    question: "¿Con qué pedido puedo reproducirlo?",
    body: "Usa el pedido ficticio R-104 de 60 €. Solicita un abono de 24 € y comprueba que quedan 36 €." },
  { project: 0, domain: "Pagos", kind: "runbook", title: "Simular un corte",
    question: "¿Cómo provoco el corte de red?",
    body: "Activa la latencia del banco de pruebas y corta la conexión tras confirmar el cargo." },
  { project: 0, domain: "Promociones", kind: "riesgo", family: 1, title: "Descuento tardío",
    question: "¿Qué falta por documentar sobre los cupones?",
    body: "El precio puede actualizarse después de confirmar el cupón. Falta documentar la solución." },
  { project: 0, domain: "Pagos", kind: "decision", title: "Criterio de salida",
    question: "¿Qué impediría publicar la versión web?",
    body: "Bloquear la versión ante cualquier abono duplicado. Exigir una regresión con respuesta tardía." },
  { project: 1, domain: "Pagos", kind: "riesgo", title: "Reintento sin conexión",
    question: "¿Qué riesgo hay al recuperar la conexión?",
    body: "Al recuperar la red, la aplicación puede volver a enviar una devolución pendiente." },
  { project: 1, domain: "Entorno", kind: "contacto", family: 2, title: "Soporte del banco",
    question: "¿Quién mantiene el simulador bancario?",
    body: "El equipo de entornos mantiene el simulador. Adjunta el identificador de ejecución al aviso." },
];

export type Scenario = {
  slug: "comercio" | "banca" | "seguros"; sector: string; company: string; projects: string[];
  heading: [string, string]; intro: string; ticket: string; evidence: string;
  question: string; answers: string[]; correct: number; retry: string;
  families: typeof families; notes: Note[]; runs: Run[];
  initialRun: string; correctedRun: string;
};

export const shop: Scenario = {
  slug: "comercio", sector: "Comercio", company: "Tienda Bruma", projects, notes, families, runs,
  initialRun: "W-217", correctedRun: "W-218",
  heading: ["Un pedido.", "Dos reembolsos."],
  intro: "Hoy te haces cargo de las pruebas de pagos. El banco ha abonado dos veces 24 € tras un corte de red. ¿Se puede publicar la versión web?",
  ticket: "de reembolso",
  evidence: "Se reutilizó la clave de idempotencia. La nueva prueba retryAfterTimeout confirma un único abono de 24 €. La prueba del cupón también pasó.",
  question: "El banco tarda en responder. ¿Qué haces antes de repetir la devolución?",
  answers: ["Enviar otra solicitud con una clave nueva.", "Consultar el movimiento y reutilizar la clave si falta el abono.", "Devolver los 60 € del pedido original."],
  correct: 1, retry: "Revisa el riesgo de duplicar el pago",
};

// Instantánea inicial del caso. Mismos denominadores y pesos que src/continuity/index.py.
export function continuity(project: number, { notes, families, runs }: Scenario = shop) {
  const local = notes.filter(n => n.project === project);
  const counts = families.map((_, i) => runs.filter(r => r.project === project && r.failures.includes(i)).length);
  const recurring = counts.flatMap((n, i) => n >= 2 ? [i] : []);
  const labeled = families.filter((_, i) => counts[i]);
  const craft = ["runbook", "dato_prueba", "contacto", "decision"];
  const rules = local.filter(n => ["regla_negocio", "riesgo"].includes(n.kind));
  const parts: [string, number, number, number][] = [
    ["Defectos documentados", recurring.filter(i => local.some(n => n.family === i && n.kind === "leccion")).length, recurring.length, 35],
    ["Etiquetas con motivo", labeled.filter(f => f.reason.length >= 20).length, labeled.length, 25],
    ["Oficio del proyecto", craft.filter(k => local.some(n => n.kind === k && n.body.length >= 40)).length, 4, 25],
    ["Reglas con respaldo", rules.filter(r => local.some(n => n.domain === r.domain && n.kind === "leccion")).length, rules.length, 15],
  ];
  const usable = parts.filter(p => p[2]);
  const score = usable.length < 2 ? null : Math.round(100 * usable.reduce((sum, [,n,d,w]) => sum + w*n/d, 0)
    / usable.reduce((sum, p) => sum + p[3], 0));
  return { score, parts };
}

export function buildGraph({ notes, families }: Scenario): Graph {
  return {
      nodes: [
        ...notes.map((n, i) => ({ id: "note-" + i, type: "knowledge" as const, label: n.title, kind: n.kind, domain: n.domain })),
        ...Array.from(new Set(notes.map(n => n.domain)), label => ({ id: label, label, type: "domain" as const })),
        ...families.map((f, i) => ({ id: String(i), label: f.title, type: "defect" as const })),
      ],
      edges: notes.flatMap((n, i) => [
        { source: "note-" + i, target: n.domain, relation: "pertenece" as const },
        ...(n.family === undefined ? [] : [{ source: "note-" + i, target: String(n.family), relation: "documenta" as const }]),
      ]),
  };
}

export const graph = buildGraph(shop);
