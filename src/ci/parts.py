"""Consolidación bajo el bloqueo de la fila test_runs de cada ejecución."""
import hashlib
import json


class DeliveryConflict(ValueError):
    """El emisor reutilizó una identidad para evidencias incompatibles."""


def merge_part(previous: dict, incoming: dict, index: int, count: int):
    """Devuelve el nuevo manifiesto o None para una reentrega idéntica."""
    digest = incoming["artifact_sha256"]
    if previous:
        if previous.get("part_count", 1) != count:
            raise DeliveryConflict("Número de partes incompatible con el run_uid")
        known = (previous.get("parts", {}).get(str(index)) if count > 1
                 else previous.get("artifact_sha256"))
        if known == digest:
            return None
        if known is not None or count == 1:
            raise DeliveryConflict("Contenido distinto para la misma parte del run_uid")
    if count == 1:
        return incoming
    parts = {**previous.get("parts", {}), str(index): digest}
    counts = {k: previous.get(k, 0) + incoming[k]
              for k in ("total", "passed", "failed", "skipped", "flaky")}
    combined = hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()
    return {**incoming, **counts, "part_count": count, "parts": parts,
            "artifact_sha256": combined,
            "complete": len(parts) == count and counts["total"] > counts["skipped"]}
