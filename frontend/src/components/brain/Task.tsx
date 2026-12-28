import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { ReviewSource } from "@/components/knowledge/KnowledgeInsights";
import type { Brain, Command, Task } from "@/lib/api/brain";
import styles from "./brain.module.css";

export type Scope = {
  data: Brain; orgId: string; userId: string; token: string; busy: boolean; send: (command: Command) => void;
};
export const outcomes = { independent: "Sin ayuda", assisted: "Con ayuda", blocked: "Bloqueada" };

export function taskName(task: Task, data: Brain) {
  if (task.run_id) return "Decisión de entrega";
  const source = data.sources.find(s => s.id === task.item_id);
  return source && source.revision === task.revision ? source.title : `Ficha · ${task.item_id?.slice(0, 8)}`;
}

export function Reference({ task, scope }: { task: Task; scope: Scope }) {
  if (task.solution) {
    const { solution, ...original } = task;
    return <div className="space-y-2">
      {original.item_id !== solution.item_id && <Reference task={original} scope={scope} />}
      <p className={styles.caption}>Solución documentada · v{solution.revision}</p>
      <Reference task={{ ...solution, prompt: task.prompt }} scope={scope} />
    </div>;
  }
  if (task.run_id) return <Link className={styles.link} target="_blank" rel="noopener noreferrer"
    href={`/app/autopilot?run=${encodeURIComponent(task.run_id)}`}>
    Ver ejecución · {task.run_id.slice(0, 8)} <ArrowUpRight size={15} />
    <span className="sr-only">(nueva pestaña)</span>
  </Link>;
  const source = scope.data.sources.find(s => s.id === task.item_id);
  if (!source || source.revision !== task.revision) {
    return <p className={styles.notice}>La versión {task.revision} de la ficha {task.item_id?.slice(0, 8)} cambió o quedó fuera de la vista. Comprueba la referencia.</p>;
  }
  return <ReviewSource readOnly source={source} orgId={scope.orgId} token={scope.token} />;
}

export function TaskSource({ task, scope }: { task: Task; scope: Scope }) {
  return <div className="min-w-0 space-y-1">
    <p className="text-[15px] font-semibold leading-6">{task.prompt}</p>
    <Reference task={task} scope={scope} />
  </div>;
}
