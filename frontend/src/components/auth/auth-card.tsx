import Link from "next/link";
import { Brand } from "@/components/layout/brand";
import { Atlas } from "@/components/brain/Atlas";

interface AuthCardProps {
  title: string;
  description: string;
  footerText: string;
  footerLinkLabel: string;
  footerLinkHref: string;
  children: React.ReactNode;
}

export function AuthCard({ title, description, footerText, footerLinkHref, footerLinkLabel, children }: AuthCardProps) {
  return (
    <main className="mnemo-public grid place-items-center px-5 py-8 sm:px-10">
      <div className="w-full max-w-5xl">
        <header className="flex items-center justify-between gap-2 pb-8">
          <Brand />
          <Link href="/" className="py-2 text-sm font-semibold text-primary hover:underline">← Volver al inicio</Link>
        </header>
        <div className="grid overflow-hidden rounded-xl border border-slate-200 bg-white md:grid-cols-[1fr_1.15fr]">
          <div className="hidden flex-col justify-between gap-7 bg-[#e9efff] p-10 md:flex" aria-hidden>
            <p className="font-mono text-[11px] uppercase tracking-[.14em] text-primary">Mnemo · Memoria de QA</p>
            <Atlas />
            <p className="font-display text-4xl font-medium leading-[1.12] tracking-tight">Cada entrega deja algo que merece la pena recordar.</p>
          </div>
          <section className="min-w-0 self-center px-5 py-9 sm:p-10 lg:p-14 [&_input]:text-base">
            <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
            <p className="mb-6 mt-2 text-sm leading-6 text-slate-600">{description}</p>
            {children}
            <p className="mt-6 border-t pt-5 text-sm text-slate-600">
              {footerText}{" "}
              <Link href={footerLinkHref} className="font-semibold text-primary hover:underline">{footerLinkLabel}</Link>
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
