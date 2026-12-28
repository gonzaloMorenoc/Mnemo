"""Evidencia compartida del proyecto. Nunca devuelve actores, respuestas ni texto histórico."""
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from src.continuity.drills import ADMINS, _role
from src.continuity.health import CRITICAL, DAYS
from src.db.pool import get_pool
from src.knowledge.insights import FIELDS, _norm, _ref, _test_tags, load_window

HISTORY = 200
LINKS = 50


def history(cur, scope):
    cur.execute("""
        select k.id::text, h.revision, h.recorded_at as at,
          array(select field from unnest(%(fields)s::text[]) as field
                where prev.revision is not null and
                (prev.content->field) is distinct from (h.content->field)) as fields
        from public.qa_knowledge k
        join public.knowledge_revisions h on h.knowledge_id=k.id
        left join public.knowledge_revisions prev on prev.knowledge_id=k.id
          and prev.revision=h.revision-1 and prev.content->>'project'=k.project
          and prev.content->>'kind' not in ('contacto','dato_prueba')
        where k.org_id=%(org)s and k.project=%(project)s and k.id=any(%(ids)s::uuid[])
          and h.content->>'project'=k.project and h.content->>'kind' not in ('contacto','dato_prueba')
        order by h.recorded_at desc, k.id, h.revision desc limit %(limit)s
    """, dict(scope, fields=list(FIELDS) + ["source", "confidence", "source_url", "run_id"], limit=HISTORY + 1))
    return cur.fetchall()


def autonomy(cur, scope):
    # La última evaluación sustituye a la anterior, incluso si dejó de ser autónoma.
    cur.execute("""
        with assessed as (
          select distinct on (k.id,d.participant) k.id, d.participant,
            d.answers->(t.n::int-1)->>'outcome' as outcome
          from public.handover_drills d
          join public.memberships m on m.user_id=d.participant and m.org_id=d.org_id
          cross join lateral jsonb_array_elements(d.tasks) with ordinality as t(task,n)
          join public.qa_knowledge k on k.id::text=t.task->>'item_id'
            and k.revision::text=t.task->>'revision' and k.org_id=d.org_id and k.project=d.project
          where d.org_id=%(org)s and d.project=%(project)s and d.state='validated'
            and k.id=any(%(ids)s::uuid[]) and not (t.task ? 'solution')
          order by k.id,d.participant,d.reviewed_at desc,d.id desc
        )
        select id::text, count(*) as assessed,
          count(*) filter (where outcome='independent') as independent
        from assessed group by id
    """, scope)
    return {r["id"]: r for r in cur.fetchall()}


def release(runs, results, cards, now, incomplete):
    if not runs:
        return None
    samples = defaultdict(dict)
    for row in results:
        samples[row["run_id"]].setdefault(row["test_name"], row["status"])
    current = samples[runs[0]["id"]]
    prior = samples[runs[1]["id"]] if len(runs) > 1 else {}
    changes = []
    counts = Counter()
    for test in sorted(current.keys() | prior.keys()):
        status, before = current.get(test), prior.get(test)
        if status == before == "pass":
            continue
        if status == "pass" and before is None:
            continue
        kind = ("missing" if not status else "regression" if status == "fail" and before == "pass"
                else "recovered" if status == "pass" else status)
        counts[kind] += 1
        changes.append(dict(name=test, before=before, status=status, kind=kind))
    changes.sort(key=lambda c: ["regression", "fail", "missing", "flaky", "skipped", "recovered"].index(c["kind"]))
    gaps = [c["id"] for c in cards if c["critical"] and
            (c["changed"] >= runs[0]["at"] or not c["tests"] or c["more"]
             or any(current.get(t["name"]) != "pass" for t in c["tests"]))]
    stale = runs[0]["at"] <= now - timedelta(days=DAYS)
    verdict = ("stop" if "fail" in current.values() else "unknown" if not current else
               "review" if incomplete or stale or gaps or counts["missing"] or len(runs) < 2 or not prior
               or any(s != "pass" for s in current.values()) else "clear")
    return dict(verdict=verdict, runs=runs, baseline=bool(prior), totals=Counter(current.values()), counts=counts,
                changes=changes[:100], total=len(changes), gaps=gaps, stale=stale)


def evidence(items, results, people):
    latest, families = {}, defaultdict(set)
    for row in results:
        latest.setdefault(row["test_name"], row)
        if row.get("family_id"):
            families[row["family_id"]].add(row["test_name"])
    cards = []
    for item in items:
        tags = item.get("tags") or []
        names = sorted(_test_tags(item) | families[item.get("defect_family_id")])
        tests = [dict(name=name, run=latest.get(name, {}).get("run_id"),
                      status=latest.get(name, {}).get("status")) for name in names[:LINKS]]
        stats = people.get(item["id"], {}) if people is not None else {}
        cards.append(dict(**_ref(item), kind=item["kind"], changed=item["changed_at"],
                          critical=any(_norm(t) in CRITICAL for t in tags),
                          operations=[t[4:].strip() for t in tags if t.startswith("api:")],
                          tests=tests, more=len(names) - len(tests),
                          assessed=stats.get("assessed", 0) if people is not None else None,
                          independent=stats.get("independent", 0) if people is not None else None))
    return cards


def analysis(*, org_id, project, user_id):
    with get_pool().connection() as conn, conn.cursor() as cur:
        cur.execute("set transaction isolation level repeatable read, read only")
        role = _role(cur, user_id, org_id, project)
        items, results, partial = load_window(cur, org_id=org_id, project=project, shared=False, active_only=True)
        scope = dict(org=org_id, project=project, ids=[k["id"] for k in items])
        events = history(cur, scope)
        people = autonomy(cur, scope) if role in ADMINS else None
        cards = evidence(items, results, people)
        cur.execute("""
            select id::text, created_at as at from public.test_runs
            where org_id=%(org)s and project=%(project)s order by created_at desc, id desc limit 2
        """, scope)
        runs = cur.fetchall()
        return dict(cards=cards, events=events[:HISTORY], truncated=len(events) > HISTORY,
                    partial=partial, team=people is not None,
                    release=release(runs, results, cards, datetime.now(timezone.utc), partial))
