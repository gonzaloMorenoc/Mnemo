-- Historial del contenido, sin vectores ni secretos de configuración.
alter table public.qa_knowledge add column if not exists revision integer not null default 1;
alter table public.qa_knowledge add column if not exists edited_by uuid;

create table if not exists public.knowledge_revisions (
    knowledge_id uuid not null references public.qa_knowledge(id) on delete cascade,
    revision integer not null,
    recorded_at timestamptz not null default now(),
    actor_id uuid,
    content jsonb not null,
    primary key (knowledge_id, revision)
);
alter table public.knowledge_revisions enable row level security;
revoke all on public.knowledge_revisions from public, anon, authenticated;

create or replace function public.record_knowledge_revision() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
    insert into public.knowledge_revisions(knowledge_id, revision, actor_id, content)
    values (new.id, new.revision,
            case when tg_op='INSERT' then new.created_by else new.edited_by end,
            to_jsonb(new) - array['embedding','edited_by','revision','org_id']);
    return new;
end
$$;

-- El estado anterior a la migración es la línea base. El último editor puede ser desconocido.
insert into public.knowledge_revisions(knowledge_id, revision, content)
select k.id, k.revision, to_jsonb(k) - array['embedding','edited_by','revision','org_id']
from public.qa_knowledge k on conflict do nothing;

create or replace function public.bump_knowledge_revision() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
    new.revision := old.revision + 1;
    new.edited_by := nullif(current_setting('mnemo.editor', true), '')::uuid;
    return new;
end
$$;

drop trigger if exists bump_knowledge_revision on public.qa_knowledge;
create trigger bump_knowledge_revision
before update of title, kind, challenge, approach, outcome, domain, tags, project,
                 source, source_url, confidence, status, defect_family_id, run_id
on public.qa_knowledge for each row execute function public.bump_knowledge_revision();

drop trigger if exists record_knowledge_revision on public.qa_knowledge;
create trigger record_knowledge_revision
after insert or update of title, kind, challenge, approach, outcome, domain, tags, project,
                 source, source_url, confidence, status, defect_family_id, run_id
on public.qa_knowledge
for each row execute function public.record_knowledge_revision();
