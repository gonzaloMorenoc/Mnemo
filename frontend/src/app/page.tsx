import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { ContinuityFigure } from "@/components/brain/ContinuityFigure";
import { Brand } from "@/components/layout/brand";
import { BackendWarmup } from "@/components/warmup/BackendWarmup";

import { CasePreview } from "./CasePreview";
import { scenarios } from "./demo/scenarios";

const highlights = [
  ["Se enchufa a tu CI", "Sube informes de JUnit, Playwright o cinco formatos más. Mnemo agrupa los fallos que se repiten entre entregas."],
  ["Memoria que se llena trabajando", "Explica por qué falla una prueba y vincula la solución. El siguiente QA podrá consultar esa decisión y comprobar la fuente."],
  ["Continuidad medida y firmada", "Ensaya el relevo con tareas del proyecto. El acta recoge el estado de la documentación y el cliente puede verificar la firma sin cuenta."],
];

export default function HomePage() {
  return (
    <div className="mnemo-public">
      <BackendWarmup />
      <div className="mx-auto max-w-[1320px] px-5 sm:px-10 lg:px-16">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d9dfe9] py-5">
          <Brand />
          <div className="flex items-center gap-3 sm:gap-4">
            <Link href="/signup" className="py-2 text-[13px] font-bold text-primary sm:text-sm">Crear cuenta</Link>
            <Link href="/login" className="inline-flex items-center gap-2 rounded-lg border border-[#b8c2d7] px-2 py-2 text-[13px] sm:px-4 sm:text-sm font-bold hover:bg-white">
              Entrar <ArrowUpRight className="hidden sm:block" size={16} aria-hidden />
            </Link>
          </div>
        </header>
        <main>
          <CasePreview cases={scenarios.map(({ slug, company, initialRun, heading, sector }) =>
            ({ slug, company, initialRun, heading, sector }))} />
          <section aria-labelledby="continuidad" className="grid items-center gap-10 border-t border-slate-300 py-14 lg:grid-cols-[1fr_1.1fr] lg:gap-20 lg:py-20">
            <div className="lg:order-last">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[.16em] text-primary">Continuidad del equipo</p>
              <h2 id="continuidad" className="mt-4 font-display text-[clamp(2rem,3.3vw,3.4rem)] font-medium leading-[1.05] tracking-tight">
                ¿Qué sabrá mañana quien tome el relevo?
              </h2>
              <ol className="mt-7 divide-y divide-slate-200">
                {highlights.map(([title, text], i) => (
                  <li key={title} className="flex items-start gap-4 py-4">
                    <span aria-hidden className="mt-1 font-mono text-xs font-semibold text-primary">0{i + 1}</span>
                    <div>
                      <h3 className="font-display text-[24px] font-semibold leading-tight tracking-tight">{title}</h3>
                      <p className="mt-1 text-sm leading-6 text-slate-600">{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <ContinuityFigure />
          </section>
        </main>
        <footer className="flex flex-wrap items-center justify-between gap-5 border-t border-slate-300 py-8">
          <Brand />
          <Link className="inline-flex items-center gap-2 text-sm font-bold text-primary hover:underline" href="/demo#relevo">
            Ensayar el relevo <ArrowUpRight size={16} aria-hidden />
          </Link>
        </footer>
      </div>
    </div>
  );
}
