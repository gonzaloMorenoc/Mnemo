"""Repeticiones ciegas y primera evidencia comparable por bloqueo original."""
from psycopg.types.json import Jsonb


def start(cur, org_id, project, user_id, command):
    # No se acepta del cliente ni el enunciado ni la respuesta del primer QA.
    cur.execute("""
        select d.tasks->b.task_index as task
        from public.handover_blockers b
        join public.handover_drills d on d.id=b.drill_id
        join public.qa_knowledge k on k.id=b.knowledge_id and k.revision=b.knowledge_revision
        where d.org_id=%s and d.project=%s and d.participant<>%s
          and b.drill_id=%s and b.task_index=%s and k.id=%s and k.revision=%s
          and d.state='validated' and not (d.tasks->0 ? 'solution')
          and k.org_id=d.org_id and k.project=d.project and k.status='activo'
          and k.kind not in ('contacto','dato_prueba')
          and exists (select 1 from public.memberships m where m.org_id=d.org_id
                      and m.role in ('owner','admin') and m.user_id<>d.participant and m.user_id<>%s)
        for share of b,k
    """, (org_id, project, user_id, command.drill_id, command.task_index,
          command.item_id, command.revision, user_id))
    row = cur.fetchone()
    if not row:
        return False
    task = dict(row["task"], solution=dict(item_id=str(command.item_id), revision=command.revision))
    cur.execute("""
        insert into public.handover_drills(org_id,project,participant,tasks,repeat_of,repeat_index)
        values (%s,%s,%s,%s,%s,%s) on conflict do nothing returning id
    """, (org_id, project, user_id, Jsonb([task]), command.drill_id, command.task_index))
    return bool(cur.fetchone())


def current(cur, drill, org_id, project):
    solution = drill["tasks"][0]["solution"]
    cur.execute("""
        select 1 from public.handover_blockers b
        join public.qa_knowledge k on k.id=b.knowledge_id and k.revision=b.knowledge_revision
        where b.drill_id=%s and b.task_index=%s and k.id=%s and k.revision=%s
          and k.org_id=%s and k.project=%s and k.status='activo'
          and k.kind not in ('contacto','dato_prueba')
        for share of b,k
    """, (drill["repeat_of"], drill["repeat_index"], solution["item_id"],
          solution["revision"], org_id, project))
    return bool(cur.fetchone())


def panel(cur, scope, role):
    if role == "viewer":
        return {}
    # El segundo QA recibe solo tareas disponibles. Las notas y los tiempos
    # del participante original no forman parte de esta consulta.
    if not scope["admin"]:
        cur.execute("""
            select b.drill_id, b.task_index, d.tasks->b.task_index as task,
                   k.id as item_id, k.revision, k.title
            from public.handover_blockers b join public.handover_drills d on d.id=b.drill_id
            join public.qa_knowledge k on k.id=b.knowledge_id and k.revision=b.knowledge_revision
            where d.org_id=%(org)s and d.project=%(project)s and d.participant<>%(user)s
              and d.state='validated' and not (d.tasks->0 ? 'solution')
              and k.org_id=d.org_id and k.project=d.project and k.status='activo'
              and k.kind not in ('contacto','dato_prueba')
              and exists (select 1 from public.memberships m where m.org_id=d.org_id
                          and m.role in ('admin','owner') and m.user_id<>d.participant)
              and not exists (select 1 from public.handover_drills r
                              where r.repeat_of=d.id and r.repeat_index=b.task_index
                                and r.comparable is distinct from false)
            order by b.resolved_at,d.id,b.task_index limit 20
        """, scope)
        return {"repeat_options": cur.fetchall()}

    # Calcular los totales antes del límite de detalle. La repetición de una
    # tarea bloqueada no crea un segundo denominador para la misma tarea.
    cur.execute(PAIRS_SQL + """
        select *,count(*) over() as total,
               count(*) filter(where status='compared') over() as compared,
               count(*) filter(where status='compared' and result->>'outcome'='independent') over() as recovered,
               count(*) filter(where status='changed') over() as changed
        from pairs order by coalesce(repeat_date,original_date) desc,drill_id,task_index limit 20
    """, scope)
    rows = cur.fetchall()
    counts = {key: rows[0][key] if rows else 0 for key in ("total", "compared", "recovered", "changed")}
    return {"recovery": {**counts, "items": [{k: v for k, v in row.items() if k not in counts and k != "project"} for row in rows]}}


PAIRS_SQL = """
        with pairs as (
            select d.project,d.id as drill_id,b.task_index,d.tasks->b.task_index as task,
                   (d.answers->b.task_index) - 'note' as original,
                   d.reviewed_at as original_date,r.reviewed_at as repeat_date,
                   case when r.state='validated' then (r.answers->0) - 'note' end as result,
                   r.tasks->0->'solution' as solution,
                   case when r.comparable then 'compared'
                        when r.comparable=false then 'changed'
                        when r.id is not null then 'pending'
                        when k.id is null then 'open' else 'ready' end as status,
                   k.id is not null and k.id::text=r.tasks->0->'solution'->>'item_id'
                     and k.revision=(r.tasks->0->'solution'->>'revision')::int as current
            from public.handover_blockers b join public.handover_drills d on d.id=b.drill_id
            left join public.qa_knowledge k on k.id=b.knowledge_id and k.revision=b.knowledge_revision
              and k.org_id=d.org_id and k.project=d.project and k.status='activo'
              and k.kind not in ('contacto','dato_prueba')
            left join lateral (
                select * from public.handover_drills a
                where a.repeat_of=d.id and a.repeat_index=b.task_index
                  and a.org_id=d.org_id and a.project=d.project
                -- Una devolución también tiene reviewed_at. Priorizar el intento
                -- activo o comparable sobre cualquier intento descartado.
                order by (a.comparable is distinct from false) desc, a.reviewed_at desc, a.id limit 1
            ) r on true
            where d.org_id=%(org)s and d.project=coalesce(%(project)s::text,d.project)
              and not (d.tasks->0 ? 'solution')
        )
"""


def summary(cur, scope):
    # Misma población que el panel, sin el límite de detalle ni campos libres.
    cur.execute(PAIRS_SQL + """
        select now() as generated_at, count(*) as total,
               count(*) filter(where status='ready') as ready,
               count(*) filter(where status='open') as unresolved,
               count(*) filter(where status='pending') as pending,
               count(*) filter(where status='changed') as changed,
               count(*) filter(where status='compared') as compared,
               count(*) filter(where status='compared' and result->>'outcome'='independent') as recovered,
               count(*) filter(where status='compared' and result->>'outcome'='assisted') as assisted,
               count(*) filter(where status='compared' and result->>'outcome'='blocked') as blocked,
               count(*) filter(where status='compared' and not current) as outdated,
               sum((original->>'minutes')::int) filter(where status='compared') as before_minutes,
               sum((result->>'minutes')::int) filter(where status='compared') as after_minutes,
               sum((original->>'interventions')::int) filter(where status='compared') as before_help,
               sum((result->>'interventions')::int) filter(where status='compared') as after_help
        from pairs
    """, scope)
    return cur.fetchone()
