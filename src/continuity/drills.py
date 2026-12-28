"""Ensayos privados del participante, revisados por otra persona de la organización."""
from psycopg.types.json import Jsonb

from src.continuity import repeats
from src.continuity.brain import snapshot
from src.db.pool import get_pool
from src.onboarding import practice

ADMINS = {"admin", "owner"}


class Unavailable(LookupError):
    pass


class Conflict(Exception):
    pass


def _role(cur, user_id, org_id, project):
    cur.execute("""
        select m.role from public.projects p join public.memberships m on m.org_id=p.org_id
        where p.org_id=%s and p.key=%s and p.archived_at is null and m.user_id=%s
    """, (org_id, project, user_id))
    row = cur.fetchone()
    if not row:
        raise Unavailable
    return row["role"]


def metrics(answers):
    independent = sum(a["outcome"] == "independent" for a in answers)
    return dict(independent=independent, total=len(answers),
                autonomy=round(100 * independent / len(answers)),
                minutes=sum(a["minutes"] for a in answers),
                interventions=sum(a["interventions"] for a in answers),
                blocked=sum(a["outcome"] == "blocked" for a in answers))


_OPEN_BLOCKERS = """
            from public.handover_blockers b join public.handover_drills d on d.id=b.drill_id
            where d.org_id=%(org)s and d.project=coalesce(%(project)s::text,d.project)
              and (d.participant=%(user)s or %(admin)s)
              and not exists (
                  select 1 from public.qa_knowledge k where k.id=b.knowledge_id and k.revision=b.knowledge_revision
                    and k.org_id=d.org_id and k.project=d.project and k.status='activo'
                    and k.kind not in ('contacto','dato_prueba'))
"""


def portfolio(*, org_id, user_id):
    """Totales de la organización en una instantánea, sin cargar notas ni fichas."""
    with get_pool().connection() as conn, conn.cursor() as cur:
        cur.execute("set transaction isolation level repeatable read, read only")
        cur.execute("select role from public.memberships where org_id=%s and user_id=%s",
                    (org_id, user_id))
        membership = cur.fetchone()
        if not membership or membership["role"] not in ADMINS:
            raise PermissionError
        cur.execute(repeats.PAIRS_SQL + """
            , evidence as (
                select project,
                       count(*) filter(where status='ready') as ready,
                       count(*) filter(where status='pending') as pending,
                       count(*) filter(where status='changed') as changed
                from pairs group by project
            ), history as (
                select project, max(reviewed_at) as last_review
                from public.handover_drills
                where org_id=%(org)s and state='validated' and not (tasks->0 ? 'solution')
                group by project
            ), opened as (
                select d.project, count(*) as blockers,
                       count(*) filter(where d.tasks->0 ? 'solution') as repeated
        """ + _OPEN_BLOCKERS + """
                group by d.project
            )
            select p.id,p.key,p.name,h.last_review,
                   case when h.last_review is not null or o.blockers>0
                        then coalesce(o.blockers,0) end as blockers,
                   coalesce(o.repeated,0) as repeated,
                   e.ready,e.pending,e.changed,e.ready+e.pending+e.changed as evidence
            from public.projects p
            left join history h on h.project=p.key
            left join opened o on o.project=p.key
            left join evidence e on e.project=p.key
            where p.org_id=%(org)s and p.archived_at is null
            order by p.name,p.key
        """, dict(org=org_id, user=user_id, admin=True, project=None))
        return {"org_id": org_id, "projects": cur.fetchall()}


def executive_report(*, org_id, project, user_id):
    with get_pool().connection() as conn, conn.cursor() as cur:
        cur.execute("set transaction isolation level repeatable read, read only")
        if _role(cur, user_id, org_id, project) not in ADMINS:
            raise PermissionError
        scope = dict(org=org_id, project=project, user=user_id, admin=True)
        cur.execute("select id from public.projects where org_id=%s and key=%s", (org_id, project))
        project_id = cur.fetchone()["id"]
        cur.execute("select count(*) as total " + _OPEN_BLOCKERS, scope)
        opened = cur.fetchone()["total"]
        return dict(project=project, project_id=project_id, open_blockers=opened, **repeats.summary(cur, scope))


def learning(*, org_id, project, user_id, track, domain):
    with get_pool().connection() as conn, conn.cursor() as cur:
        cur.execute("set transaction isolation level repeatable read, read only")
        role = _role(cur, user_id, org_id, project)
        path = practice.preview(cur, org_id=org_id, project=project, user_id=user_id, track=track, domain=domain)
        return {**path, "role": role}


def dashboard(*, org_id, project, user_id):
    with get_pool().connection() as conn, conn.cursor() as cur:
        cur.execute("set transaction isolation level repeatable read, read only")
        role = _role(cur, user_id, org_id, project)
        report = snapshot(cur, org_id=org_id, project=project, user_id=user_id)
        scope = dict(org=org_id, project=project, user=user_id, admin=role in ADMINS)
        # Los borradores solo son visibles para su autor. La cola de revisión
        # y el historial tienen límites independientes para no ocultar el ensayo propio.
        cur.execute("""
            with visible as (
                select d.id, d.draft_saved_at, d.comparable, d.version, d.state, d.tasks, d.answers, d.feedback, d.started_at,
                       d.submitted_at, d.reviewed_at, d.participant=%(user)s as mine,
                       coalesce(nullif(p.display_name,''), left(d.participant::text,8)) as participant,
                       coalesce(nullif(r.display_name,''), left(d.reviewer::text,8)) as reviewer
                from public.handover_drills d
                left join public.profiles p on p.user_id=d.participant
                left join public.profiles r on r.user_id=d.reviewer
                where d.org_id=%(org)s and d.project=%(project)s
                  and (d.participant=%(user)s or (%(admin)s and d.state<>'draft'))
                  and not exists (select 1 from public.handover_drills orig
                                  where orig.id=d.repeat_of and orig.participant=%(user)s
                                    and d.state='submitted')
            )
            , queue as (
            (select * from visible where mine and state<>'validated')
            union all
            (select * from visible where not mine and state='submitted' order by submitted_at, id limit 10)
            union all
            (select * from visible where state='validated' and not (tasks->0 ? 'solution')
             order by reviewed_at desc, id limit 10)
            union all
            (select * from visible where state='validated' and tasks->0 ? 'solution'
             order by reviewed_at desc, id limit 10)
            )
            select * from queue order by reviewed_at desc nulls first, submitted_at, id
        """, scope)
        drills = cur.fetchall()
        for drill in drills:
            if drill["state"] == "validated":
                drill["metrics"] = metrics(drill["answers"])
        cur.execute("""
            select d.id as drill_id, b.task_index, d.tasks->b.task_index as task,
                   d.answers->b.task_index->>'note' as note, count(*) over() as total
        """ + _OPEN_BLOCKERS + """
            order by d.reviewed_at, d.id, b.task_index limit 20
        """, scope)
        blockers = cur.fetchall()
        cur.execute("""
            select exists(select 1 from public.memberships
              where org_id=%(org)s and role in ('owner','admin') and user_id<>%(user)s) as available,
              (select count(*) from public.handover_drills
               where org_id=%(org)s and project=%(project)s and state='submitted'
                 and participant<>%(user)s and %(admin)s
                 and not exists (select 1 from public.handover_drills orig
                                 where orig.id=handover_drills.repeat_of and orig.participant=%(user)s)) as pending
        """, scope)
        queue = cur.fetchone()
        return {**report, **repeats.panel(cur, scope, role), "role": role, "drills": drills, "blockers": blockers,
                "reviewer_available": queue["available"], "pending_count": queue["pending"],
                "blocker_count": blockers[0]["total"] if blockers else 0}


def _resolve(cur, drill_id, org_id, project, user_id, command):
    cur.execute("""
        update public.handover_blockers b
        set knowledge_id=k.id, knowledge_revision=k.revision, resolved_by=%s, resolved_at=now()
        from public.qa_knowledge k
        where b.drill_id=%s and b.task_index=%s
          and k.id=%s and k.revision=%s and k.org_id=%s and k.project=%s and k.status='activo'
          and k.kind not in ('contacto','dato_prueba')
          and not exists (select 1 from public.qa_knowledge old where old.id=b.knowledge_id and old.revision=b.knowledge_revision
                          and old.org_id=k.org_id and old.project=k.project and old.status='activo'
                          and old.kind not in ('contacto','dato_prueba'))
    """, (user_id, drill_id, command.task_index, command.item_id, command.revision, org_id, project))
    if not cur.rowcount:
        raise Conflict("El bloqueo o la ficha han cambiado. Actualiza el panel.")


def change(*, org_id, project, user_id, command):
    with get_pool().connection() as conn, conn.cursor() as cur:
        role = _role(cur, user_id, org_id, project)
        action = command.action
        if role not in {"member", *ADMINS} or (action in ("validate", "return", "resolve") and role not in ADMINS):
            raise PermissionError
        if action == "repeat":
            # Los responsables pueden consultar el historial original, por lo
            # que el ensayo ciego corresponde a un miembro sin ese acceso.
            if role != "member":
                raise PermissionError
            if not repeats.start(cur, org_id, project, user_id, command):
                raise Conflict("La tarea ya no está disponible o tienes un ensayo abierto. Actualiza el panel.")
            return
        if action in ("start", "practice"):
            if action == "practice":
                preview = practice.preview(cur, org_id=org_id, project=project, user_id=user_id,
                                           track=command.track, domain=command.domain)
                tasks = [s["task"] for s in preview["steps"]]
            else:
                preview = snapshot(cur, org_id=org_id, project=project, user_id=user_id)
                tasks = preview["tasks"]
            if command.task_signature and preview["task_signature"] != command.task_signature:
                raise Conflict("Han cambiado las tareas. Actualiza el panel para revisarlas.")
            if not tasks:
                raise Conflict("Añade una ficha operativa o importa resultados antes de iniciar el ensayo.")
            cur.execute("""
                insert into public.handover_drills(org_id,project,participant,tasks)
                values (%s,%s,%s,%s) on conflict do nothing returning id
            """, (org_id, project, user_id, Jsonb(tasks)))
            if not cur.fetchone():
                raise Conflict("Ya tienes un ensayo abierto. Actualiza el panel.")
            return

        cur.execute("""
            select id, participant=%s as mine, state, version, tasks, answers, repeat_of, repeat_index,
                   exists (select 1 from public.handover_drills orig
                           where orig.id=handover_drills.repeat_of and orig.participant=%s) as original_author
            from public.handover_drills where id=%s and org_id=%s and project=%s for update
        """, (user_id, user_id, command.drill_id, org_id, project))
        drill = cur.fetchone()
        if not drill or (not drill["mine"] and (role not in ADMINS or drill["state"] == "draft")):
            raise Unavailable
        if action == "resolve":
            return _resolve(cur, drill["id"], org_id, project, user_id, command)
        if drill["version"] != command.version:
            raise Conflict("El ensayo cambió. Actualiza el panel antes de continuar.")
        if action == "withdraw":
            if not drill["mine"] or drill["state"] != "submitted":
                raise PermissionError
            cur.execute("update public.handover_drills set version=version+1, state='draft',"
                        " submitted_at=null where id=%s", (drill["id"],))
            return
        if action in ("save", "submit", "discard"):
            if not drill["mine"] or drill["state"] != "draft":
                raise PermissionError
            if action == "discard":
                cur.execute("delete from public.handover_drills where id=%s", (drill["id"],))
                return
            answers = [a.model_dump() if a else None for a in command.answers]
            if len(answers) != len(drill["tasks"]) or (action == "submit" and None in answers):
                raise Conflict("Registra el resultado de cada tarea del ensayo.")
            cur.execute("""
                update public.handover_drills set answers=%s, version=version+1,
                  state=case when %s then 'submitted' else 'draft' end,
                  submitted_at=case when %s then now() end,
                  draft_saved_at=case when %s then clock_timestamp() end
                where id=%s returning version, draft_saved_at
            """, (Jsonb(answers), action == "submit", action == "submit", action == "save", drill["id"]))
            return cur.fetchone() if action == "save" else None

        if drill["mine"] or drill["original_author"] or role not in ADMINS or drill["state"] != "submitted":
            raise PermissionError
        validated = action == "validate"
        comparable = None
        if validated and "solution" in drill["tasks"][0]:
            comparable = repeats.current(cur, drill, org_id, project)
        cur.execute("""
            update public.handover_drills set state=%s, version=version+1,
                reviewed_at=now(), reviewer=%s, feedback=%s, comparable=%s where id=%s
        """, ("validated" if validated else "draft", user_id, command.feedback, comparable, drill["id"]))
        if validated:
            for i, answer in enumerate(drill["answers"]):
                if answer["outcome"] == "blocked":
                    cur.execute("insert into public.handover_blockers(drill_id,task_index) values (%s,%s)",
                                (drill["id"], i))
