import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { ContinuityFigure } from "@/components/brain/ContinuityFigure";
import { Brand } from "@/components/layout/brand";
import { BackendWarmup } from "@/components/warmup/BackendWarmup";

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
          <div className="grid items-center gap-10 py-12 md:py-16 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:py-[6vw]">
            <section>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[.16em] text-primary">Memoria de proyectos de QA</p>
              <h1 className="mt-6 max-w-[16ch] text-balance font-display text-[clamp(2.6rem,5.25vw,4.9rem)] font-medium leading-[1.02] tracking-[-.045em]">
                Cuando un consultor rota, <em className="text-primary">el conocimiento se queda.</em>
              </h1>
              <p className="mt-5 max-w-[48ch] text-base leading-[1.7] text-slate-600 sm:text-lg">
                Mnemo conecta las pruebas, los fallos y las decisiones de tu equipo para que quien llegue sepa qué probar, qué salió mal y por qué.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
                <Link href="/demo" className="inline-flex items-center gap-4 rounded-lg bg-primary px-5 py-3.5 text-sm font-bold text-white hover:bg-primary-hover">
                  Explorar demo <ArrowRight size={17} aria-hidden />
                </Link>
                <Link href="/verify" className="inline-flex items-center gap-2 py-2 text-sm font-bold text-primary underline-offset-4 hover:underline">
                  Verificar un acta <ArrowUpRight size={15} aria-hidden />
                </Link>
              </div>
              <p className="mt-3 text-xs text-slate-600">Sin registro · Comercio, banca y seguros · Datos ficticios</p>
            </section>
            <ContinuityFigure />
          </div>
          <ol className="grid gap-8 pb-14 md:grid-cols-3 lg:gap-14">
            {highlights.map(([title, text], i) => (
              <li key={title} className="border-t border-slate-300 pt-5">
                <span aria-hidden className="font-mono text-xs font-semibold text-primary">0{i + 1}</span>
                <h2 className="mt-3 font-display text-[27px] font-semibold leading-tight tracking-tight">{title}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">{text}</p>
              </li>
            ))}
          </ol>
        </main>
      </div>
    </div>
  );
}
