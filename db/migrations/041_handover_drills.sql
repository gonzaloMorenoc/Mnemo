-- Ensayos internos, independientes del acta de traspaso firmada.
create table if not exists public.handover_drills (
    id uuid primary key default gen_random_uuid(),
    org_id uuid not null,
    project text not null,
    foreign key (org_id, project) references public.projects(org_id, key) on delete cascade,
    participant uuid not null references auth.users(id) on delete cascade,
    started_at timestamptz not null default now(),
    version integer not null default 1,
    state text not null default 'draft' check (state in ('draft','submitted','validated')),
    tasks jsonb not null check (jsonb_array_length(tasks) between 1 and 5),
    answers jsonb not null default '[]',
    submitted_at timestamptz,
    reviewed_at timestamptz,
    reviewer uuid references auth.users(id) on delete set null,
    feedback text,
    check (reviewer is distinct from participant),
    check (state = 'draft' or (submitted_at is not null and jsonb_array_length(tasks) = jsonb_array_length(answers))),
    check (state <> 'validated' or reviewed_at is not null)
);
create unique index if not exists drill_in_progress
    on public.handover_drills(org_id, project, participant) where state <> 'validated';
create index if not exists drill_history
    on public.handover_drills(org_id, project, state, reviewed_at desc);

-- Cada bloqueo validado se cierra con una ficha concreta del proyecto.
create table if not exists public.handover_blockers (
    drill_id uuid not null references public.handover_drills(id) on delete cascade,
    task_index integer not null check (task_index between 0 and 4),
    primary key (drill_id, task_index),
    knowledge_id uuid references public.qa_knowledge(id) on delete set null,
    knowledge_revision integer,
    resolved_by uuid references auth.users(id) on delete set null,
    resolved_at timestamptz
);
alter table public.handover_drills enable row level security;
alter table public.handover_blockers enable row level security;
revoke all on public.handover_drills, public.handover_blockers from public, anon, authenticated;
