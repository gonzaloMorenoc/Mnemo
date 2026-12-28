"""Revisión de la memoria activa del proyecto, sin puntuaciones ni escrituras."""
from collections import Counter, defaultdict
from datetime import timedelta

from src.knowledge.insights import _norm, _ref, _test_tags

DAYS = 90
LIMIT = 40
CRITICAL = {"critico", "crítico", "flujo-critico", "flujo-crítico", "critical"}


def authorship(cur, org_id, project, ids):
    # Nunca devolver identidades al navegador. Contar solo revisiones del mismo
    # proyecto y dominio, excluyendo contenido privado.
    if not ids:
        return {}
    cur.execute("""
        select k.id::text, case when count(distinct h.actor_id)=1 and bool_and(h.actor_id is not null)
                               then min(h.actor_id::text) end as author
        from public.qa_knowledge k
        join public.knowledge_revisions h on h.knowledge_id=k.id
        where k.org_id=%s and k.project=%s and k.id=any(%s::uuid[]) and k.status='activo'
          and k.kind not in ('contacto','dato_prueba')
          and h.content->>'project'=k.project and h.content->>'domain'=k.domain
          and h.content->>'kind' not in ('contacto','dato_prueba')
        group by k.id
    """, (org_id, project, ids))
    return {row["id"]: row["author"] for row in cur.fetchall()}


def health_report(active, conflicts, latest, families, *, now, authors, partial):
    findings = []
    domains = defaultdict(list)
    guides = {_norm(k["domain"]) for k in active if k["kind"] == "runbook"
              and _norm(k.get("domain")) and _norm(k.get("approach"))}
    critical = 0

    def add(kind, priority, rows, reason, action, **evidence):
        findings.append(dict(kind=kind, priority=priority, refs=[_ref(r) for r in rows[:4]],
                             affected=len(rows), reason=reason, action=action, **evidence))

    for pair in conflicts:
        add("conflict", 1, [pair["left"], pair["right"]], "Dos fichas contienen instrucciones que podrían ser incompatibles.",
            "Contrasta ambas versiones con el equipo y corrige la que haya dejado de aplicarse.",
            quotes=[pair["left_quote"], pair["right_quote"]])

    for item in active:
        domain = _norm(item.get("domain"))
        if domain:
            domains[domain].append(item)
        tag = next((t for t in item.get("tags") or [] if _norm(t) in CRITICAL), None)
        if tag:
            critical += 1
            if domain not in guides and not (item["kind"] in ("flujo", "runbook") and _norm(item.get("approach"))):
                add("coverage", 1, [item], f"Etiqueta «{tag}». No se encontró un procedimiento con pasos "
                    "en el dominio ni un flujo con pasos en la propia ficha.",
                    "Documenta los pasos y el resultado esperado en un procedimiento del mismo dominio.")

        age = (now - (item["updated_at"] or item["created_at"])).days
        if age >= DAYS:
            add("age", 3, [item], f"{age} días sin actualizar la ficha.",
                "Contrasta las instrucciones con el sistema actual. Actualiza o retira la ficha si procede.",
                days=age)

        names = _test_tags(item) | families.get(item.get("defect_family_id"), set())
        if not names:
            if item["kind"] in ("riesgo", "regla_negocio", "flujo"):
                add("evidence", 2, [item], "Sin pruebas vinculadas en la muestra.",
                    "Vincula una prueba con la etiqueta test:nombre y comprueba su ejecución.")
            continue
        issues = []
        for name in sorted(names):
            row = latest.get(name)
            if not row:
                issues.append((2, name, "Sin resultado en la muestra."))
            elif row["ran_at"] <= item["changed_at"]:
                issues.append((2, name, "El resultado no es posterior a la última revisión."))
            elif row["ran_at"] <= now - timedelta(days=DAYS):
                issues.append((2, name, f"El resultado tiene {(now - row['ran_at']).days} días."))
            elif row["status"] == "fail":
                issues.append((1, name, "La última ejecución de la prueba falló."))
            elif row["status"] != "pass":
                issues.append((2, name, "La última ejecución fue intermitente u omitida."))
        if issues:
            priority, name, reason = min(issues)
            row = latest.get(name) or {}
            add("evidence", priority, [item], reason,
                "Revisa la prueba y ejecútala de nuevo después de verificar la ficha.",
                test=name, run_id=row.get("run_id"), ran_at=row.get("ran_at"),
                missing=len(issues), linked=len(names))

    for rows in domains.values():
        writers = {authors.get(row["id"]) for row in rows}
        if len(rows) >= 2 and len(writers) == 1 and None not in writers:
            add("ownership", 2, rows, f"Las revisiones de {len(rows)} fichas del dominio tienen un único autor registrado.",
                "Pide a otra persona que repita el procedimiento y documente lo que haya faltado.")

    findings.sort(key=lambda f: (f["priority"], -f.get("days", 0), f["refs"][0]["id"]))
    counts = Counter()
    items = []
    for finding in findings:
        counts[finding["kind"]] += 1
        if counts[finding["kind"]] <= LIMIT:
            items.append(finding)
    return dict(days=DAYS, partial=partial, counts=counts, critical=critical, items=items,
                urgent=sum(f["priority"] == 1 for f in findings), total=len(findings))
