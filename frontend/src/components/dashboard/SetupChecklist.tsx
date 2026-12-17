import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export type SetupStep = {
  n: number;
  title: string;
  description: string;
  href: string;
  cta: string;
  done: boolean;
  highlight?: boolean;
};

export function SetupChecklist({
  steps,
  loading,
}: {
  steps: SetupStep[];
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div data-testid="checklist-skeleton" className="space-y-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const next = steps.find(s => !s.done);
  return (
    <ol className="divide-y border-y">
      {steps.map(s => (
        <li key={s.n} className="grid grid-cols-[32px_1fr] items-center gap-x-4 gap-y-3 py-5 sm:grid-cols-[32px_1fr_auto]">
          <span data-testid={s.done ? `step-done-${s.n}` : `step-todo-${s.n}`}
            className={`grid size-8 place-items-center rounded-full font-mono text-xs font-semibold ${s.done
              ? "bg-emerald-100 text-emerald-800" : s === next ? "bg-primary text-white" : "border border-slate-300 text-slate-600"}`}>
            <span className="sr-only">{s.done ? "Completado" : "Pendiente"}</span>
            {s.done ? <Check size={16} aria-hidden /> : String(s.n).padStart(2, "0")}
          </span>
          <div>
            <p className="text-[15px] font-bold">{s.title}</p>
            <p className="mt-1 text-sm leading-5 text-slate-600">{s.description}</p>
          </div>
          <Button asChild size="sm" className="col-start-2 h-9 w-fit sm:col-start-3"
            variant={s === next ? "default" : "outline"}>
            <Link href={s.href}>{s.cta}</Link>
          </Button>
        </li>
      ))}
    </ol>
  );
}
