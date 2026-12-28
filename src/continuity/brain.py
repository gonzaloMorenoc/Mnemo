"""Panel operativo por proyecto. Solo evidencia local, sin IA ni efectos externos."""
import json
from collections import Counter, defaultdict
from datetime import datetime, timezone
from hashlib import sha256

from src.ai.evidence import PRIVATE_KINDS
from src.continuity.health import DAYS, authorship, health_report
from src.continuity.index import read_index
from src.knowledge.insights import analyze, load_window, _ref, _test_tags

PROMPTS = {
    "runbook": "Reproduce el procedimiento en pruebas e indica cómo verificaste el entorno.",
    "regla_negocio": "Diseña un caso límite e indica los datos ficticios y el resultado esperado.",
    "flujo": "Recorre el flujo en pruebas y explica cómo comprobaste el resultado.",
    "riesgo": "Propón una prueba que revele el riesgo y explica cuándo bloquearías la entrega.",
    "decision": "Explica la decisión y en qué situación habría que revisarla.",
    "leccion": "Reproduce el diagnóstico y explica cómo distinguirías una regresión.",
}
MAX_GAPS = 30


# Un aviso por ficha y motivo. Se conserva una muestra acotada de pruebas.
_ISSUES = {
    "failure": ("Prueba vinculada fallida", "Revisa el fallo de la última ejecución de esta prueba."),
    "missing": ("Sin resultado reciente", "Comprueba el nombre de la prueba y ejecútala en este proyecto."),
    "before": ("Cambio sin verificar", "Repite la prueba para comprobar la última revisión."),
    "pending": ("Sin resultado estable", "Revisa los reintentos y las pruebas omitidas tras el cambio."),
}


def _issues(item, names, latest):
    grouped = defaultdict(list)
    for name in sorted(names):
        row = latest.get(name)
        if not row:
            reason = "missing"
        elif row["ran_at"] <= item["changed_at"]:
            reason = "before"
        elif row["status"] == "fail":
            reason = "failure"
        elif row["status"] == "pass":
            continue
        else:
            reason = "pending"
        grouped[reason].append(name)
    for reason, tests in grouped.items():
        # El enlace corresponde siempre al primer ejemplo mostrado.
        if reason != "missing":
            tests.sort(key=lambda name: latest[name]["ran_at"], reverse=True)
        yield reason, tests, latest.get(tests[0], {}).get("run_id")


def task_signature(tasks):
    return sha256(json.dumps(tasks, sort_keys=True).encode()).hexdigest()


def build_report(items, results, *, project, now, partial, supported, authors=None):
    active = [k for k in items if k["project"] == project and k["status"] == "activo"
              and k["kind"] not in PRIVATE_KINDS]
    insights = analyze(active, results, project=project, days=DAYS, now=now, partial=partial)
    latest, families = {}, defaultdict(set)
    for result in results:  # load_window ordena por ejecución y resuelve estados repetidos.
        latest.setdefault(result["test_name"], result)
        if result.get("family_id"):
            families[result["family_id"]].add(result["test_name"])
    gaps, tasks = [], []

    def gap(kind, title, action, refs=(), run=None, tests=()):
        gaps.append(dict(kind=kind, title=title, action=action, refs=list(refs), run_id=run,
                         examples=tests[:3], affected=len(tests)))

    if not results:
        gap("ci", "Sin resultados de pruebas", "Conecta el CI o importa un informe de este proyecto.")
    if not any(k["kind"] == "runbook" for k in active):
        gap("guide", "Sin procedimiento en las fichas analizadas",
            "Documenta cómo preparar el entorno y comprobar que funciona.")
    for conflict in insights["conflicts"]:
        gap("conflict", "Posible contradicción", "Contrasta las dos versiones con el equipo.",
            (conflict["left"], conflict["right"]))

    # Un ensayo conserva referencias y versiones, nunca el contenido de las fichas.
    if results:
        tasks.append(dict(prompt="Revisa la ejecución y justifica si publicarías esta versión.",
                          run_id=results[0]["run_id"]))
    for kind, prompt in PROMPTS.items():
        source = next((k for k in active if k["kind"] == kind), None)
        if source and len(tasks) < 5:
            tasks.append(dict(prompt=prompt, item_id=source["id"], revision=source["revision"]))

    for item in active:
        if item["kind"] not in ("riesgo", "regla_negocio", "flujo"):
            continue
        names = _test_tags(item) | families.get(item.get("defect_family_id"), set())
        ref = [_ref(item)]
        if not names:
            gap("link", "Sin prueba vinculada", "Añade una etiqueta test:nombre o vincula una familia.", ref)
        for reason, tests, run in _issues(item, names, latest):
            gap(reason, *_ISSUES[reason], ref, run, tests)
        if item["kind"] != "flujo" and item["id"] not in supported:
            gap("support", "Sin respaldo en el dominio", "Añade una lección o patrón del mismo dominio.", ref)
    for old in insights["stale"]:
        gap("age", f'{old["age_days"]} días sin revisión', "Confirma si la ficha sigue vigente.", [old])

    order = ["failure", "conflict", "ci", "guide", "before", "pending", "link", "missing", "support", "age"]
    gaps.sort(key=lambda g: order.index(g["kind"]))
    health = health_report(active, insights["conflicts"], latest, families, now=now,
                           authors=authors or {}, partial=insights["partial"])
    return dict(project=project, health=health, active=len(active), partial=insights["partial"],
                gap_count=len(gaps), gaps=gaps[:MAX_GAPS], tasks=tasks, task_signature=task_signature(tasks),
                tests=Counter(r["status"] for r in latest.values()),
                recent=[dict(name=name, status=r["status"], run_id=r["run_id"], ran_at=r["ran_at"])
                        for name, r in latest.items() if r["status"] in ("fail", "flaky")][:5],
                sources=[_ref(k) for k in active])


def snapshot(cur, *, org_id, project, user_id):
    index = read_index(cur, org_id=org_id, project=project, user_id=user_id)
    items, results, partial = load_window(cur, org_id=org_id, project=project, shared=False, active_only=True)
    cur.execute("""
        select k.id::text from public.qa_knowledge k
        where k.org_id=%s and k.project=%s and k.status='activo' and k.kind in ('riesgo','regla_negocio')
          and k.id=any(%s::uuid[]) and exists (
            select 1 from public.qa_knowledge m
            where m.org_id=k.org_id and m.project=k.project and m.domain=k.domain
              and m.kind in ('leccion','patron') and m.status='activo')
    """, (org_id, project, [k["id"] for k in items]))
    supported = {r["id"] for r in cur.fetchall()}
    authors = authorship(cur, org_id, project, [k["id"] for k in items])
    report = build_report(items, results, project=project, now=datetime.now(timezone.utc),
                          partial=partial, supported=supported, authors=authors)
    return {**report, "continuity": index}
