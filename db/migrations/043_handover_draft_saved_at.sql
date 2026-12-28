-- No atribuir una hora de guardado ficticia a borradores anteriores.
alter table public.handover_drills add column draft_saved_at timestamptz;
