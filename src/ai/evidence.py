"""Contratos compartidos entre preguntas, onboarding y planes."""
from typing import Any

from src.ai.generate import MAX_CONTEXT_SOURCES

PRIVATE_KINDS = frozenset({"dato_prueba", "contacto"})


def model_sources(sources: list[dict]) -> list[dict]:
    """La lista autorizada debe coincidir con la ventana enviada al modelo."""
    return [s for s in sources if s.get("kind") not in PRIVATE_KINDS][:MAX_CONTEXT_SOURCES]


def verified_ids(value: Any, sources: list[dict]) -> list[str]:
    """Acepta identificadores presentes en el contexto de esta misma petición."""
    allowed = {s["id"] for s in sources}
    if not isinstance(value, list):
        return []
    return list(dict.fromkeys(v for v in value if isinstance(v, str) and v in allowed))


def strings(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [v for v in value if isinstance(v, str) and v.strip()]
