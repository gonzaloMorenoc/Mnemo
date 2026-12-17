"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import type { Scenario } from "./demo/story";
import s from "./landing.module.css";

type Preview = Pick<Scenario, "slug" | "sector" | "company" | "heading" | "initialRun">;

type TraceData = [string, string, string, string, string, string, string];
const traces: Record<Scenario["slug"], TraceData> = {
  comercio: ["Pedido R-104", "24 €", "Primer abono", "+24 €", "Reintento", "+24 €", "El banco confirma dos abonos para la misma devolución."],
  banca: ["Saldo inicial", "1.000 €", "Orden A", "−700 €", "Orden B", "−700 €", "Dos transferencias simultáneas dejan la cuenta en −400 €."],
  seguros: ["Parte AR-901", "900 €", "Factura F-41", "−150 €", "Factura F-42", "−150 €", "La aseguradora descuenta dos veces la misma franquicia."],
};

function Trace({ data }: { data: TraceData }) {
  return <svg viewBox="0 0 400 180" role="img" aria-label={`${data[0]} ${data[1]}, ${data[2]} ${data[3]}, ${data[4]} ${data[5]}`} className={s.trace}>
    <defs>
      <pattern id="paper" width="10" height="10" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r=".92" fill="#b0c5f6" />
      </pattern>
    </defs>
    <rect width="400" height="180" fill="url(#paper)" />
    <g fill="none" stroke="#3158d1" strokeWidth="1.6">
      <path d="M142 90h29c38 0 15-46 55-46h24"/>
      <path d="M171 90c38 0 15 46 55 46h24" strokeDasharray="4 3"/>
      <circle cx="171" cy="90" r="4" fill="white"/>
      <path d="m239 39 7 5-7 5m0 82 7 5-7 5"/>
    </g>
    {[0, 1, 2].map((n) => <g key={n} transform={`translate(${n ? 250 : 7} ${[54,8,100][n]})`}>
      <rect x="4" y="4" width="137" height="72" rx="5" fill="#c6d6ff"/>
      <rect width="137" height="72" rx="5" fill={n ? "#fff" : "#2146c6"} stroke="#2146c6"/>
      <g fill={n ? "#153785" : "white"}>
        <text x="13" y="23" fontSize="14" className="font-mono">{data[2*n]}</text>
        <text x="13" y="56" fontSize="26" fontWeight="650">{data[2*n+1]}</text>
      </g>
      {n === 2 && <g transform="translate(124 4)">
        <circle r="11" fill="#ffb996" stroke="#bb4b13"/>
        <path d="M0 -5v6m0 3v1" stroke="#692800" strokeWidth="2.5" strokeLinecap="round"/>
      </g>}
    </g>)}
  </svg>;
}

export function CasePreview({ cases }: { cases: Preview[] }) {
  const [selected, select] = useState(0);
  const current = cases[selected];
  const trace = traces[current.slug];
  return (
    <div className="grid items-center gap-10 py-12 md:py-16 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:py-[4.5vw]">
      <section>
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[.16em] text-primary">Memoria de proyectos de QA</p>
        <h1 className="mt-6 max-w-[14ch] text-balance font-display text-[clamp(2.6rem,5vw,4.65rem)] font-medium leading-[1.02] tracking-[-.045em]">
          Cuando un consultor rota, <em className="block text-primary">el conocimiento se queda.</em>
        </h1>
        <p className="mt-5 max-w-[48ch] text-base leading-[1.7] text-slate-600 sm:text-lg">
          Mnemo conecta las pruebas, los fallos y las decisiones de tu equipo para que quien llegue sepa qué probar, qué salió mal y por qué.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
          <Link href={selected ? "/demo#" + current.slug : "/demo"} prefetch={false} className="inline-flex items-center gap-4 rounded-lg bg-primary px-5 py-3.5 text-sm font-bold text-white hover:bg-primary-hover">
            Explorar demo <ArrowRight size={17} aria-hidden />
          </Link>
          <Link href="/verify" className="inline-flex items-center gap-2 py-2 text-sm font-bold text-primary underline-offset-4 hover:underline">
            Verificar un acta <ArrowUpRight size={15} aria-hidden />
          </Link>
        </div>
        <p className="mt-3 text-xs text-slate-600">Sin registro · Visita guiada de 2 min · Datos ficticios</p>
      </section>
      <section className={s.casebook} aria-label="Casos de la demo">
        <div role="group" aria-label="Elige un sector" className={s.sectors}>
          {cases.map(({ sector, slug }, i) => <button key={slug} type="button" aria-pressed={i === selected}
            onClick={() => select(i)}>{sector}</button>)}
        </div>
        <div aria-live="polite" aria-atomic="true" className={s.sheet}>
          <div className={s.meta}><span>{current.company}</span><span>{current.initialRun}</span></div>
          <h2>{current.heading[0]} <em>{current.heading[1]}</em></h2>
          <Trace data={trace}/>
          <p>{trace[6]}</p>
        </div>
        <Link href={"/demo#" + current.slug} prefetch={false} className={s.caseLink}>
          Investigar el caso de {current.sector.toLowerCase()} <ArrowRight size={18} aria-hidden />
        </Link>
      </section>
    </div>
  );
}
