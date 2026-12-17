"use client";

import { useState } from "react";
import { Atlas } from "./Atlas";

const layers = [
  ["Defectos", "¿Qué fallos han vuelto a aparecer y qué aprendimos de ellos?"],
  ["Criterio", "¿Por qué marcamos ese fallo como intermitente?"],
  ["Oficio", "¿Cómo se prepara el entorno antes de probar una entrega?"],
  ["Reglas", "¿Qué evidencia respalda las reglas y los riesgos del proyecto?"],
];

export function ContinuityFigure() {
  const [selected, setSelected] = useState<number>();
  return (
    <figure className="relative min-w-0 rounded-xl border border-[#d1dfff] bg-[#eaf0ff] px-4 py-5 sm:px-7 sm:py-7">
      <figcaption className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[.13em] text-primary">
        <span>Índice de continuidad</span><span aria-hidden>Fig. 01</span>
      </figcaption>
      <div className="mx-auto my-2 max-w-[480px]"><Atlas active={selected} /></div>
      <div role="group" aria-label="Dimensiones del índice" className="grid grid-cols-2 gap-1 border-y border-[#c6d5f8] py-2 sm:grid-cols-4">
        {layers.map(([label], i) => <button key={label} type="button" aria-pressed={selected === i}
          onClick={() => setSelected(selected === i ? undefined : i)}
          className="flex min-h-11 items-center gap-1.5 rounded-md px-1.5 text-left text-xs font-bold hover:bg-white/60 aria-pressed:bg-white aria-pressed:text-primary">
          <span className="font-mono text-[10px] text-primary">0{i + 1}</span>{label}
        </button>)}
      </div>
      <p className="mt-4 min-h-11 text-sm leading-[1.55] text-slate-700" aria-live="polite">
        {selected === undefined ? "Elige una capa para explorar qué puede averiguar la persona que toma el relevo." : layers[selected][1]}
      </p>
    </figure>
  );
}
