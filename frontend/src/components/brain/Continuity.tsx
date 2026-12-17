import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import type { ContinuityResponse } from "@/lib/api/types";
import { Atlas } from "./Atlas";
import styles from "./brain.module.css";

const dimensions: Record<string, [string, string, string]> = {
  memoria_defectos: ["Defectos con lección", "Revisar propuestas de los defectos recurrentes", "/app/knowledge?tab=propuestas"],
  razon_etiquetas: ["Etiquetas justificadas", "Revisar motivos en Defect DNA", "/app/defects"],
  oficio: ["Oficio documentado", "Documentar procedimientos, decisiones, contactos o datos de prueba", "/app/knowledge?tab=capturar"],
  reglas_respaldadas: ["Reglas con respaldo", "Revisar reglas y riesgos por dominio", "/app/knowledge?tab=explorar"],
};

export function Continuity({ index }: { index: ContinuityResponse }) {
  const [active, setActive] = useState<number>();
  return (
    <section aria-label="Continuidad del proyecto" className={styles.plate}>
      <div className={styles.score}>
        <h2 className={styles.caption}>Índice de continuidad</h2>
        {index.score === null ?
          <div className="my-4"><p className={styles.heading}>Sin datos</p>
            <p className="mt-1 text-xs">Hace falta medir al menos dos dimensiones.</p></div> :
          <p className={styles.scoreValue}>{index.score}<span> / 100</span></p>}
        <Link className={styles.link} href="/app/continuity">Índice y acta <ArrowUpRight size={15} /></Link>
      </div>
      <div className={styles.illustration}><Atlas active={active} /></div>
      <ol className={styles.dimensions} onMouseLeave={() => setActive(undefined)}>
        {index.dimensions.map((d, i) => {
          const [name, title, href] = dimensions[d.key] ?? [d.label, d.label, "/app/continuity"];
          return <li key={d.key}>
            <Link href={href} title={title} onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)} onBlur={() => setActive(undefined)}>
              <span className="font-mono text-[11px] text-[#4261bc]">0{i + 1}</span>
              <span>{name}</span>
              <span className={styles.rule} aria-hidden>
                {d.den > 0 && <span style={{ width: (100 * d.num / d.den) + "%" }} />}
              </span>
              <strong className="text-right font-mono text-xs">{d.den ? `${d.num}/${d.den}` : <span className="font-sans font-medium text-slate-600">Sin datos</span>}</strong>
              <ArrowUpRight size={14} aria-hidden />
            </Link>
          </li>;
        })}
      </ol>
    </section>
  );
}
