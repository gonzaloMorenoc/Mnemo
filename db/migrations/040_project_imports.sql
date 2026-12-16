-- Una decisión de curación por proyecto, incluida la biblioteca común.
drop index if exists public.uq_knowledge_proposals_org_external_ref;
create unique index uq_knowledge_proposals_org_external_ref
    on public.knowledge_proposals (org_id, external_ref, project) nulls not distinct
    where external_ref is not null;
