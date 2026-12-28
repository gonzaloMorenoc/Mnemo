"""Itinerario reproducible con evidencias del proyecto y práctica validada del participante."""
from collections import Counter

from src.ai.evidence import PRIVATE_KINDS
from src.continuity.brain import PROMPTS, task_signature
from src.knowledge.insights import _norm, _ref, _test_tags, load_window

FUNCTIONAL = ("flujo", "regla_negocio", "riesgo")
TECHNICAL = ("runbook", "decision", "leccion", "patron")
TRACKS = {"general": FUNCTIONAL + TECHNICAL, "functional": FUNCTIONAL, "technical": TECHNICAL}
EXERCISES = {**PROMPTS, "patron": "Aplica el patrón a un escenario de prueba y explica cómo comprobarías el resultado."}
ORDER = {"blocked": 0, "assisted": 1, "new": 2, "independent": 3}


def itinerary(items, results, history, *, project, track, domain, partial):
    active = [k for k in items if k["project"] == project and k["status"] == "activo"
              and k["kind"] not in PRIVATE_KINDS and k["kind"] in EXERCISES]
    domains = {_norm(k.get("domain")): k["domain"].strip() for k in active if _norm(k.get("domain"))}
    area = _norm(domain)
    scoped = [k for k in active if not area or _norm(k.get("domain")) == area]
    kinds = TRACKS[track]
    # La revisión forma parte de la tarea. Una versión anterior no acredita la nueva.
    outcomes = {task_signature([row["task"]]): row["outcome"] for row in history}
    steps = []

    def step(kind, task, **details):
        state = outcomes.get(task_signature([task]), "new")
        steps.append(dict(kind=kind, task=task, state=state, **details))

    for item in scoped:
        kind = item["kind"]
        if kind in kinds:
            task = dict(prompt=EXERCISES[kind], item_id=item["id"], revision=item["revision"])
            step(kind, task, source=_ref(item))

    # Un fallo histórico por nombre de prueba, aunque después se haya corregido.
    # En un dominio concreto solo valen asociaciones explícitas del proyecto.
    names = {name for item in scoped for name in _test_tags(item)}
    families = {k["defect_family_id"] for k in scoped if k.get("defect_family_id")}
    seen = set()
    for result in results:
        name = result["test_name"]
        if result["status"] != "fail" or name in seen:
            continue
        if area and name not in names and result.get("family_id") not in families:
            continue
        seen.add(name)
        task = dict(run_id=result["run_id"],
                    prompt=f"Investiga el fallo histórico de «{name}». Explica cómo reproducirlo y qué prueba descartaría una regresión.")
        step("incident", task, ran_at=result["ran_at"], test=name)
        if len(seen) == 5:
            break

    counts = Counter(s["state"] for s in steps)
    # Primero las lagunas demostradas. Con igual resultado, alternar tipos antes
    # de repetir uno para que una colección de reglas no desplace la práctica.
    rank = {kind: i for i, kind in enumerate((*kinds, "incident"))}
    occurrences = Counter()
    for entry in steps:
        key = (entry["state"], entry["kind"])
        entry["position"] = occurrences[key]
        occurrences[key] += 1
    steps.sort(key=lambda s: (ORDER[s["state"]], s["position"], rank[s["kind"]]))
    batch = [s for s in steps if s["state"] != "independent"][:5]
    incident = next((s for s in steps if s["kind"] == "incident" and s["state"] != "independent"), None)
    if incident and incident not in batch and batch[-1]["state"] == incident["state"]:
        batch[-1] = incident
    for entry in batch:
        del entry["position"]
    tasks = [s["task"] for s in batch]
    return dict(project=project, partial=partial, domains=[domains[k] for k in sorted(domains)],
                counts={key: counts[key] for key in ORDER}, total=len(steps), steps=batch,
                task_signature=task_signature(tasks))


def preview(cur, *, org_id, project, user_id, track, domain):
    items, results, partial = load_window(cur, org_id=org_id, project=project, shared=False, active_only=True)
    params = (org_id, project, user_id)
    cur.execute("""
        select distinct on (t.task) t.task, d.answers->(t.n::int-1)->>'outcome' as outcome
        from public.handover_drills d
        cross join lateral jsonb_array_elements(d.tasks) with ordinality as t(task,n)
        where d.org_id=%s and d.project=%s and d.participant=%s and d.state='validated'
          and not (d.tasks->0 ? 'solution')
        order by t.task, d.reviewed_at desc, d.id desc
    """, params)
    path = itinerary(items, results, cur.fetchall(), project=project, track=track, domain=domain, partial=partial)
    cur.execute("""
        select state from public.handover_drills
        where org_id=%s and project=%s and participant=%s and state<>'validated'
    """, params)
    current = cur.fetchone()
    return {**path, "current": current["state"] if current else None}
