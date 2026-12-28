import { useState } from "react";
import { compareContracts, maxBytes } from "./openapi";
import { count, matchingCards, type Card } from "./analysis";
import s from "./brain.module.css";

export function Contracts({ cards, render }: { cards: Card[]; render: (card: Card) => React.ReactNode }) {
  const [files, setFiles] = useState<(File | null)[]>([null, null]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [changes, setChanges] = useState<ReturnType<typeof compareContracts>>();
  const [limit, setLimit] = useState(20);
  async function compare() {
    if (!files[0] || !files[1]) return;
    setBusy(true);
    setError("");
    setChanges(undefined);
    try {
      if (files.some(f => f && f.size > maxBytes)) throw Error("Cada archivo admite hasta 1 MiB.");
      setChanges(compareContracts(await files[0].text(), await files[1].text()));
      setLimit(20);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron leer los contratos.");
    } finally { setBusy(false); }
  }
  return <section className="space-y-5">
    <p>Compara operaciones y requisitos de entrada en OpenAPI 3.0 y 3.1. Los dos archivos se procesan en este navegador. Revisa tipos, respuestas y seguridad por separado.</p>
    <div className="grid gap-4 md:grid-cols-2">{["Versión anterior", "Versión candidata"].map((label, index) =>
      <label key={label} className="min-w-0">{label}
        <input type="file" className={s.input} disabled={busy} accept=".json,.yaml,.yml" onChange={e => {
          const file = e.target.files?.[0] ?? null;
          setFiles(files.map((f, i) => i === index ? file : f));
          setChanges(undefined);
          setError("");
        }} />
      </label>)}</div>
    <button className={s.primary} disabled={busy || files.includes(null)} onClick={compare}>Comparar contratos</button>
    <p>Para enlazar pruebas, añade <code>api:POST /pagos</code> y <code>test:nombre</code> a la misma ficha. Revisa cada ficha antes de guardar cambios en la memoria.</p>
    {error && <p role="alert" className={s.notice}>{error}</p>}
    {changes && <p role="status">{changes.length ? count(changes.length, "cambio") + " · " + count(changes.filter(c => c.risk).length, "posible incompatibilidad", "posibles incompatibilidades") : "Sin cambios en las operaciones ni nuevos requisitos detectados."}</p>}
    {changes?.slice(0, limit).map((change, i) => {
      const matches = matchingCards(cards, change.operation);
      return <details key={i} className="border-t py-3">
        <summary><b>{change.operation}</b> · {change.reason} · {count(matches.length, "ficha")}</summary>
        {!matches.length && <p className="mt-3">Sin vínculos. Revisa la cobertura de <code>api:{change.operation}</code>.</p>}
        {matches.map(render)}
      </details>;
    })}
    {changes && changes.length > limit && <button className={s.link} onClick={() => setLimit(limit + 20)}>Ver más cambios</button>}
  </section>;
}
