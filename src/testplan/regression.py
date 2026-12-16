"""Selección explicable de regresión basada en datos del proyecto, sin ejecutar el diff."""
import codecs
import re
import unicodedata
from collections import defaultdict

from src.ai.evidence import PRIVATE_KINDS
from src.knowledge.insights import _ref, _test_tags

_STOP = set("""
como para con por que los las una del al usuario quiero poder debe desde cuando esta este sin
con el son sus se entre nuevo nueva hacer cambio cambios solo cambiar validar verificar permitir
given when then and the for from into with this that not can should user want new return class
def import export const function async await public private string false true null test tests
src app spec file index main api json html java tsx jsx css js py ts sql int value data
""".split())
_STATUS = {"pass": 0, "skipped": 1, "flaky": 2, "fail": 3}


def _terms(text):
    split = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", text)
    norm = unicodedata.normalize("NFKD", split.casefold())
    norm = "".join(c for c in norm if not unicodedata.combining(c))
    return {w for w in re.findall("[a-z][a-z0-9]*", norm) if 3 <= len(w) <= 48 and w not in _STOP}


def _git_path(value):
    """Git puede entrecomillar rutas y escapar bytes UTF-8 en octal."""
    if len(value) >= 2 and value.startswith('"') and value.endswith('"'):
        try:
            return codecs.escape_decode(value[1:-1].encode())[0].decode()
        except ValueError:
            return value
    return value


def _header_paths(header):
    # Git deja espacios sin comillas. Si la ruta se repite, incluso " b/" puede
    # formar parte del nombre, por lo que primero comprobamos el separador central.
    mid = len(header) // 2
    if header[mid:mid + 3] == " b/" and header.startswith("a/") and header[2:mid] == header[mid + 3:]:
        return (header[2:mid],)
    if header.startswith('"'):
        match = re.match(r'"(?:\\.|[^"\\])*" ', header)
        if not match:
            return ()
        split = match.end() - 1
    else:
        split = header.find(' "b/')
        if split < 0:
            split = header.find(" b/")
        if split < 0:
            return ()
    old, new = _git_path(header[:split]), _git_path(header[split + 1:])
    if old.startswith("a/") and new.startswith("b/"):
        return old[2:], new[2:]
    return ()


def _change(changes):
    paths, lines = set(), []
    raw = changes.splitlines()
    diff = any(line.startswith(("diff --git ", "@@ ", "+++ ", "--- ")) for line in raw)
    for line in raw:
        if line.startswith("diff --git "):
            names = _header_paths(line.removeprefix("diff --git "))
        elif line.startswith(("rename from ", "rename to ", "copy from ", "copy to ")):
            names = (_git_path(line.split(" ", 2)[2]),)
        elif line.startswith(("+++ ", "--- ")):
            names = (re.sub(r"^[ab]/", "", _git_path(line[4:].split("\t")[0])),)
        elif not diff:
            names = (line.strip(),)
        else:
            if line.startswith(("+", "-")):
                lines.append(line[1:])
            continue
        for path in names:
            if path and path != "/dev/null":
                paths.add(path.replace("\\", "/").removeprefix("./"))
    return paths, _terms(" ".join([*paths, *lines]))


def _match(item, terms, paths):
    tags = item.get("tags") or []
    files = {t[5:].strip().removeprefix("./") for t in tags if t.startswith("path:")}
    if paths & files:
        return "path", sorted(paths & files)[:3]
    meta = [item["title"], item.get("domain") or "", *(t for t in tags if not t.startswith(("test:", "path:")))]
    words = _terms(" ".join(meta)) & terms
    if words:
        return "topic", sorted(words)[:5]
    body = " ".join(item.get(field) or "" for field in ("challenge", "approach", "outcome"))
    words = _terms(body) & terms
    return ("text", sorted(words)[:5]) if len(words) >= 2 else None


def recommend(items, results, *, project, story="", changes="", limit=10, partial=False):
    paths, terms = _change(changes)
    terms |= _terms(story)
    history, families = defaultdict(dict), defaultdict(set)
    direct = set()
    for result in results:
        name, run = result["test_name"], result["run_id"]
        old = history[name].get(run)
        if old is None or _STATUS[result["status"]] > _STATUS[old["status"]]:
            history[name][run] = result
        if result.get("family_id"):
            families[result["family_id"]].add(name)
        if result.get("file") and result["file"].replace("\\", "/").removeprefix("./") in paths:
            direct.add(name)

    links, family_links = defaultdict(list), defaultdict(list)
    unmatched = []
    for item in items:
        if (item["status"] != "activo" or item["kind"] in PRIVATE_KINDS
                or item.get("project") not in (project, None)):
            continue
        match = _match(item, terms, paths)
        if not match:
            continue
        rule, evidence = match
        explicit = _test_tags(item)
        if item.get("project") is None:
            explicit.intersection_update(history)
        fid = item.get("defect_family_id")
        if not explicit and not families.get(fid):
            unmatched.append(_ref(item))
            continue
        points = {"path": 50, "topic": 32, "text": 20}[rule]
        points += 10 if item["kind"] == "riesgo" else 0
        source = {**_ref(item), "kind": item["kind"], "rule": rule, "matches": evidence}
        for name in explicit:
            links[name].append({**source, "via": "tag", "points": points + 10})
        if families.get(fid):
            family_links[fid].append({**source, "via": "family", "points": points + 5})

    def strongest(sources):
        return sorted(sources, key=lambda s: (-s["points"], s["id"]))[:3]

    for fid, sources in family_links.items():
        best = strongest(sources)
        for name in families[fid]:
            links[name].extend(best)

    ranked = []
    for name in history.keys() | links.keys():
        words = sorted(_terms(name) & terms)[:5]
        # Si una ficha apunta por etiqueta y familia, prevalece la etiqueta.
        by_id = {s["id"]: s for s in reversed(links.get(name, []))}
        sources = strongest(by_id.values())
        if not (words or sources or name in direct):
            continue
        runs = sorted(history.get(name, {}).values(),
                      key=lambda r: (r["ran_at"], _STATUS[r["status"]], r["run_id"]), reverse=True)
        latest = runs[0] if runs else None
        status = latest["status"] if latest else "unknown"
        failures = sum(r["status"] == "fail" for r in runs)
        # Una señal por dimensión. Duplicar una ficha no aumenta el peso.
        weights = {"file": 65 if name in direct else 0,
                   "memory": sources[0]["points"] if sources else 0,
                   "name": min(36, 18 * len(words)),
                   "latest": {"fail": 15, "flaky": 8, "skipped": 4}.get(status, 0),
                   "recurrence": min(10, max(0, failures - 1) * 2)}
        ranked.append({"name": name, "score": sum(weights.values()), "weights": weights,
                       "matches": words, "sources": sources[:3], "runs": len(runs),
                       "failures": failures, "status": status, "observed": bool(runs),
                       "last_run_id": latest["run_id"] if latest else None,
                       "last_seen": latest["ran_at"] if latest else None})
    ranked.sort(key=lambda r: (-r["score"], r["name"]))
    return {"project": project, "partial": partial, "observed": len(history),
            "matched": len(ranked), "recommendations": ranked[:limit],
            "unlinked": unmatched[:10], "unlinked_count": len(unmatched)}
