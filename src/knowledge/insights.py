"""Indicadores reproducibles de revisión. No se modifica la memoria ni se llama al LLM."""
import re
from collections import defaultdict
from datetime import datetime, timezone
from itertools import islice

from src.ai.evidence import PRIVATE_KINDS

MAX_ITEMS = 500
MAX_RUNS = 100
MAX_RESULTS = 20000
MAX_CARDS = 50
MAX_CLAIMS = 128
FIELDS = ("title", "challenge", "approach", "outcome", "domain", "tags", "kind", "status",
          "defect_family_id")
TEXT = ("title", "challenge", "approach", "outcome")
# Solo frases equivalentes salvo una negación, polaridad o cantidad con unidad.
_OPPOSITES = {"permitido": "prohibido", "permitida": "prohibida", "activo": "inactivo",
              "activa": "inactiva", "obligatorio": "opcional", "obligatoria": "opcional",
              "enabled": "disabled", "true": "false"}
_QUANTITY = re.compile(r"\b(\d{1,8})\s*(minutos?|horas?|días?|segundos?|intentos?|ms|euros?|mb|gb|%)"
                       r"(?!\w)")
_NEGATION = re.compile(r"\b(no|not)\s+(?=se |permite|debe|es |puede|admite|requiere|allowed|enabled)")


def _norm(value):
    return " ".join((value or "").casefold().split())


def _claims(row):
    for field in TEXT:
        for phrase in re.split(r"[\n;!?]|(?<!\d)\.|\.(?!\d)", row.get(field) or ""):
            text = _norm(phrase).strip(" .")
            if not text or len(text) > 320:
                continue
            # Una frase corta como «5 intentos» solo es comparable bajo el mismo título.
            base, count = _NEGATION.subn("", text)
            anchor = _norm(row["title"]) if len(base.split()) <= 2 else ""
            if count <= 1:
                yield ("negation", anchor, base), bool(count), phrase.strip()
            if count:
                continue
            words = text.split()
            for positive, negative in _OPPOSITES.items():
                if words.count(positive) + words.count(negative) == 1:
                    key = tuple("*" if w in (positive, negative) else w for w in words)
                    yield ("polarity", anchor, positive, key), positive in words, phrase.strip()
            matches = list(_QUANTITY.finditer(text))
            if len(matches) == 1 and not re.search(r"\d[.,]\d", text):
                m = matches[0]
                key = text[:m.start()] + "# " + m[2].rstrip("s") + text[m.end():]
                yield ("quantity", anchor, key), int(m[1]), phrase.strip()


def _ref(row):
    return {key: row.get(key) for key in ("id", "title", "revision", "project", "domain", "source")}


def _conflicts(rows):
    index, seen = {}, set()
    for row in rows:
        for key, value, quote in row["claims"]:
            group = (_norm(row.get("domain")), key)
            examples = index.setdefault(group, {})
            for other_value, (other, excerpt) in examples.items():
                pair = (row["id"], other["id"])
                if value != other_value and row["id"] != other["id"] and pair not in seen:
                    seen.add(pair)
                    yield {"rule": key[0], "left": _ref(other), "right": _ref(row),
                           "left_quote": excerpt, "right_quote": quote}
                    break
            # Dos ejemplos distintos bastan para señalar un desacuerdo en este grupo.
            if len(examples) < 2:
                examples.setdefault(value, (row, quote))


def _test_tags(row):
    return {tag[5:].strip() for tag in row.get("tags") or []
            if tag.startswith("test:") and tag[5:].strip()}


def _relations(row, risks, families):
    old = row["previous"]
    domains = {_norm(r.get("domain")) for r in (old, row)} - {""}
    family_ids = {str(r["defect_family_id"]) for r in (old, row) if r.get("defect_family_id")}
    affected = []
    for risk in risks:
        if risk["id"] == row["id"]:
            continue
        if str(risk.get("defect_family_id")) in family_ids:
            affected.append({**_ref(risk), "via": "family"})
        elif _norm(risk.get("domain")) in domains:
            affected.append({**_ref(risk), "via": "domain"})
    tests = {name: "family" for fid in family_ids for name in families[fid]}
    tests.update({name: "tag" for name in _test_tags(old) | _test_tags(row)})
    return affected, tests


def analyze(rows, results, *, project, days, now, partial=False):
    """Entradas ordenadas por fecha descendente y acotadas por organización y proyecto."""
    rows = [r for r in rows if r.get("project") in (project, None) and r["kind"] not in PRIVATE_KINDS]
    active = [r for r in rows if r["status"] == "activo"]
    risks = [r for r in active if r["kind"] == "riesgo"]
    latest, families = {}, defaultdict(set)
    # Desempate conservador ante varios estados para el mismo nombre en un run.
    priority = {"fail": 4, "flaky": 3, "skipped": 2, "pass": 1}
    for result in results:
        name = result["test_name"]
        prior = latest.get(name)
        if prior is None or (prior["ran_at"] == result["ran_at"]
                             and priority[result["status"]] > priority[prior["status"]]):
            latest[name] = result
        if result.get("family_id"):
            families[result["family_id"]].add(name)
    stale = []
    for r in reversed(active):
        age = (now - (r["updated_at"] or r["created_at"])).days
        if age >= days:
            stale.append({**_ref(r), "age_days": age})
    conflicts = []
    claim_rows = []
    for row in active:
        claims = list(islice(_claims(row), MAX_CLAIMS + 1))
        partial = partial or len(claims) > MAX_CLAIMS
        claim_rows.append({**row, "claims": claims[:MAX_CLAIMS]})
    for pair in _conflicts(claim_rows):
        conflicts.append(pair)
        if len(conflicts) > MAX_CARDS:
            break
    impacts = []
    for r in rows:
        old = r.get("previous")
        if not old or old.get("kind") in PRIVATE_KINDS or old.get("project") not in (project, None):
            continue
        changes = [k for k in FIELDS if old.get(k) != r.get(k)]
        if not changes:
            continue
        risks_hit, linked = _relations(r, risks, families)
        tests = []
        for name, via in sorted(linked.items()):
            result = latest.get(name)
            state = "unknown"
            if result:
                state = result["status"] if result["ran_at"] > r["changed_at"] else "before"
            tests.append({"name": name, "via": via, "state": state,
                          "run_id": result["run_id"] if result else None,
                          "ran_at": result["ran_at"] if result else None})
        tests.sort(key=lambda t: t["state"] == "pass")
        impacts.append({**_ref(r), "changed_at": r["changed_at"], "fields": changes,
                        "risks": risks_hit[:10], "risk_count": len(risks_hit),
                        "tests": tests[:15], "test_count": len(tests),
                        "passing": sum(t["state"] == "pass" for t in tests)})
        if len(impacts) > MAX_CARDS:
            break
    return {"project": project, "days": days, "analyzed": len(rows),
            "partial": partial or max(map(len, (impacts, conflicts, stale))) > MAX_CARDS,
            "stale": stale[:MAX_CARDS], "conflicts": conflicts[:MAX_CARDS],
            "impacts": impacts[:MAX_CARDS]}


_ITEMS = """
select k.id::text, k.kind, k.title, k.challenge, k.approach, k.outcome, k.domain, k.tags,
       k.defect_family_id::text, k.source, k.status, k.project, k.revision, k.updated_at,
       k.created_at, h.recorded_at as changed_at, prev.content as previous
from public.qa_knowledge k
join public.knowledge_revisions h on h.knowledge_id=k.id and h.revision=k.revision
left join public.knowledge_revisions prev on prev.knowledge_id=k.id and prev.revision=k.revision-1
where k.org_id=%(org)s and (k.project=%(project)s or (%(shared)s and k.project is null))
  and (%(active_only)s = false or k.status='activo')
  and k.kind not in ('contacto','dato_prueba')
order by coalesce(k.updated_at,k.created_at) desc, k.id limit %(items)s
"""

_RESULTS = """
with runs as (
    select id, created_at from public.test_runs where org_id=%(org)s and project=%(project)s
    order by created_at desc, id desc limit %(runs)s
), outcomes as (
    -- Un solo estado explícito por prueba y ejecución, incluso si hay homónimos.
    select distinct on (t.run_id, t.test_name) t.run_id, t.test_name, t.status
    from runs r join public.test_results t on t.run_id=r.id and t.org_id=%(org)s
    order by t.run_id, t.test_name,
             case t.status when 'fail' then 1 when 'flaky' then 2 when 'skipped' then 3 else 4 end
), diagnostics as (
    select distinct f.run_id, f.test_name, f.defect_family_id, f.file
    from runs r join public.failures f on f.run_id=r.id and f.org_id=%(org)s
)
-- Un reintento recuperado también genera diagnóstico. Solo inferir fallo sin resultado.
select r.id::text as run_id, r.created_at as ran_at, test_name,
       coalesce(t.status, 'fail') as status, f.defect_family_id::text as family_id, f.file
from outcomes t full join diagnostics f using (run_id, test_name)
join runs r on r.id=run_id
order by ran_at desc, run_id desc, test_name, status, family_id, file
limit %(results)s
"""


def load_window(cur, *, org_id, project, shared=True, active_only=False):
    params = dict(org=org_id, project=project, shared=shared, active_only=active_only, items=MAX_ITEMS + 1,
                  runs=MAX_RUNS, results=MAX_RESULTS + 1)
    cur.execute(_ITEMS, params)
    items = cur.fetchall()
    cur.execute("select exists(select 1 from public.test_runs where org_id=%(org)s"
                " and project=%(project)s offset %(runs)s) as truncated", params)
    older_runs = cur.fetchone()["truncated"]
    cur.execute(_RESULTS, params)
    results = cur.fetchall()
    partial = older_runs or len(items) > MAX_ITEMS or len(results) > MAX_RESULTS
    return items[:MAX_ITEMS], results[:MAX_RESULTS], partial


def load_insights(cur, *, org_id, project, days):
    items, results, partial = load_window(cur, org_id=org_id, project=project)
    return analyze(items, results, project=project, days=days,
                   now=datetime.now(timezone.utc), partial=partial)
