-- El vínculo apunta a la tarea concreta. Si desaparece la cuenta de origen,
-- preservar el ensayo del segundo participante sin inventar una comparación.
alter table public.handover_drills
    add column repeat_of uuid,
    add column repeat_index integer,
    add column comparable boolean,
    add foreign key (repeat_of, repeat_index)
        references public.handover_blockers(drill_id, task_index) on delete set null,
    add check ((repeat_of is null) = (repeat_index is null)),
    add check (repeat_of is null or (id <> repeat_of and jsonb_array_length(tasks) = 1)),
    add check (comparable is null or state = 'validated');

-- Una repetición en curso o una primera validación comparable por bloqueo.
-- Un cambio de fuente durante el ensayo permite otro intento tras la revisión.
create unique index handover_repeat_first on public.handover_drills(repeat_of, repeat_index)
    where repeat_of is not null and comparable is distinct from false;
create index handover_repeat_history on public.handover_drills(repeat_of, repeat_index, reviewed_at desc)
    where repeat_of is not null;
