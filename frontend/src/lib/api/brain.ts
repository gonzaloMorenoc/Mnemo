import { apiRequest } from "./client";
import type { ContinuityResponse, KnowledgeReference } from "./types";

type Solution = { item_id: string; revision: number };
type BlockerKey = Solution & { drill_id: string; task_index: number };
export type Task = { solution?: Solution; prompt: string; item_id?: string; revision?: number; run_id?: string };
export type Answer = {
  outcome: "independent" | "assisted" | "blocked";
  note: string;
  minutes: number;
  interventions: number;
};
export type Recovery = {
  total: number; compared: number; recovered: number; changed: number;
  items: {
    drill_id: string; task_index: number; task: Task;
    original: Omit<Answer, "note">; result: Omit<Answer, "note"> | null;
    original_date: string; repeat_date: string | null;
    solution: Solution | null; current: boolean | null;
    status: "compared" | "changed" | "pending" | "open" | "ready";
  }[];
};
export type DraftReceipt = { version: number; draft_saved_at: string };
export type Drill = {
  draft_saved_at?: string | null;
  comparable?: boolean | null;
  id: string;
  version: number;
  state: "draft" | "submitted" | "validated";
  participant: string;
  reviewer: string | null;
  mine: boolean;
  started_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  tasks: Task[];
  answers: (Answer | null)[];
  feedback: string | null;
  metrics?: {
    independent: number; total: number; autonomy: number; minutes: number; interventions: number; blocked: number;
  };
};
export type HealthKind = "conflict" | "coverage" | "evidence" | "ownership" | "age";
export type HealthReport = {
  days: number; partial: boolean; total: number; urgent: number; critical: number;
  counts: Partial<Record<HealthKind, number>>;
  items: {
    kind: HealthKind; priority: 1 | 2 | 3; reason: string; action: string;
    affected: number; refs: KnowledgeReference[]; quotes?: string[];
    test?: string; run_id?: string | null; ran_at?: string | null; missing?: number; linked?: number;
  }[];
};
export type Brain = {
  health?: HealthReport;
  project: string;
  role: "owner" | "admin" | "member" | "viewer";
  continuity: ContinuityResponse;
  active: number;
  partial: boolean;
  tests: Partial<Record<"pass" | "fail" | "flaky" | "skipped", number>>;
  recent: { name: string; status: "fail" | "flaky"; run_id: string; ran_at: string }[];
  gap_count: number;
  task_signature: string;
  reviewer_available: boolean;
  pending_count: number;
  gaps: { kind: string; title: string; examples: string[]; affected: number; action: string; refs: KnowledgeReference[]; run_id: string | null }[];
  sources: KnowledgeReference[];
  tasks: Task[];
  drills: Drill[];
  repeat_options?: (BlockerKey & { task: Task; title: string })[];
  recovery?: Recovery;
  blocker_count: number;
  blockers: { drill_id: string; task_index: number; task: Task; note: string }[];
};
type Existing = { drill_id: string; version: number };
export type Track = "general" | "functional" | "technical";
export type PracticePath = {
  project: string; role: Brain["role"]; domains: string[]; partial: boolean;
  total: number; current: "draft" | "submitted" | null; task_signature: string;
  counts: Record<Answer["outcome"] | "new", number>;
  steps: {
    kind: string; task: Task; state: Answer["outcome"] | "new"; source?: KnowledgeReference;
    test?: string; ran_at?: string;
  }[];
};
export type Command =
  | { action: "practice"; task_signature: string; track: Track; domain: string }
  | { action: "start"; task_signature: string }
  | (Existing & { action: "submit"; answers: (Answer | null)[] })
  | (Existing & { action: "return" | "validate"; feedback: string })
  | (Existing & { action: "discard" | "withdraw" })
  | (BlockerKey & { action: "resolve" | "repeat" });

export type ExecutiveReport = {
  project: string; project_id: string; generated_at: string;
  total: number; ready: number; unresolved: number; pending: number; changed: number;
  compared: number; recovered: number; assisted: number; blocked: number; outdated: number;
  open_blockers: number; before_minutes: number | null; after_minutes: number | null;
  before_help: number | null; after_help: number | null;
};

export type PortfolioProject = {
  id: string; key: string; name: string; last_review: string | null;
  blockers: number | null; repeated: number;
  evidence: number | null; ready: number | null; pending: number | null; changed: number | null;
};

export function loadPortfolio(token: string, orgId: string, signal?: AbortSignal) {
  return apiRequest<{ org_id: string; projects: PortfolioProject[] }>(
    `/api/v2/brain/portfolio?${new URLSearchParams({ org_id: orgId })}`, "GET", { token, signal });
}

export function brainApi(token: string, orgId: string, project: string) {
  const params = new URLSearchParams({ org_id: orgId, project });
  return {
    learning: (track: Track, domain: string, signal: AbortSignal) =>
      apiRequest<PracticePath>(`/api/v2/brain/learning?${params}&${new URLSearchParams({ track, domain })}`, "GET", { token, signal }),
    report: (signal?: AbortSignal) => apiRequest<ExecutiveReport>(`/api/v2/brain/report?${params}`, "GET", { token, signal }),
    load: () => apiRequest<Brain>(`/api/v2/brain?${params}`, "GET", { token }),
    save: (drill_id: string, version: number, answers: Drill["answers"], signal: AbortSignal) =>
      apiRequest<DraftReceipt & { ok: boolean }>(`/api/v2/brain/drills?${params}`, "POST", {
        token, signal, body: { action: "save", answers, drill_id, version },
      }),
    change: (body: Command) => apiRequest<{ ok: boolean }>(`/api/v2/brain/drills?${params}`, "POST", { token, body }),
  };
}
