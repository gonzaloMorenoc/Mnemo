-- Conservar la evidencia que originó cada acción incluso al repetir el triaje.
alter table public.triage_verdicts add column if not exists superseded_at timestamptz;
create index if not exists idx_triage_verdicts_current
    on public.triage_verdicts (run_id, failure_id) where superseded_at is null;
