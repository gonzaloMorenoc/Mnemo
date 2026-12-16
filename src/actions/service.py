import logging
from typing import Any, Callable, Dict, Optional

from src.memory.visibility import repo_is_private

from src.actions.base import Actuator, CodeHost, NullCodeHost

logger = logging.getLogger(__name__)

_CATEGORIES = ("quarantine", "ticket", "self_heal")


def _sanitize_md(text: str, *, limit: int = 2000) -> str:
    """Neutraliza el texto del LLM antes de meterlo en el markdown del PR/Issue:
    rompe fences de código y markers HTML (que podrían colisionar con el marker de Mnemo)."""
    t = (text or "")[:limit]
    return t.replace("```", "ʼʼʼ").replace("<!--", "&lt;!--").replace("-->", "--&gt;")


def _self_heal_body(payload: Dict[str, Any]) -> str:
    if payload.get("ai_repair"):
        return (
            "**Reparación propuesta por IA** (Mnemo Autopilot, Nivel 2).\n\n"
            f"- Archivo: `{payload.get('file', '')}`\n"
            f"- Bloque actual: `{payload.get('broken_locator', '')}`\n"
            f"- Bloque propuesto: `{payload.get('suggested_locator', '')}`\n\n"
            f"## Razonamiento\n{_sanitize_md(payload.get('reasoning', ''))}\n\n"
            "> ⚠️ **Parche propuesto por IA — NO auto-validado.** El CI del proyecto y un revisor "
            "humano deben verificarlo antes de fusionar; puede enmascarar una regresión real.\n\n"
            "> PR borrador automático — requiere revisión humana; nunca auto-merge."
        )
    return (
        "**Self-heal de locator** (Mnemo Autopilot, Nivel 2).\n\n"
        f"- Locator roto: `{payload.get('broken_locator', '')}`\n"
        f"- Locator sugerido: `{payload.get('suggested_locator', '')}`\n"
        f"- Archivo: `{payload.get('file', '')}`\n\n"
        f"## Razonamiento\n{_sanitize_md(payload.get('reasoning', ''))}\n\n"
        "> ⚠️ **Verificar:** si este cambio de UI proviene de un cambio en el código de "
        "producción, curar el locator podría enmascarar una regresión real. Confirmar que es "
        "un cambio de UI legítimo antes de aprobar.\n\n"
        "> PR borrador automático — requiere revisión humana; nunca auto-merge."
    )


class ActionService:
    """Orquesta la capa de acción. Nivel 2: nada externo sin approve. La materialización
    es por-org (codehost_factory) y reintentable (proposed→approved→materialized)."""

    def __init__(self, *, repo, actuators: Dict[str, Actuator],
                 actions_repo=None,
                 codehost_factory: Optional[Callable[[str, str], CodeHost]] = None,
                 ai_repair: Optional[Actuator] = None,
                 memory_fn: Optional[Callable[..., list]] = None):
        self.repo = repo                                  # lecturas de contexto (assurance)
        self.actions_repo = actions_repo or repo          # CRUD de acciones
        self.actuators = actuators
        self._codehost_factory = codehost_factory or (lambda org_id, user_id: NullCodeHost())
        self._ai_repair = ai_repair
        self._memory_fn = memory_fn                       # FamilyMemoryRepository.load

    def propose_actions(self, *, user_id: str, run_id: str) -> Dict[str, int]:
        verdicts = self.repo.get_run_actionable_verdicts(user_id=user_id, run_id=run_id)
        counts = {c: 0 for c in _CATEGORIES}
        counts["skipped"] = 0
        proposals = []
        org_id = None
        memo: Dict[str, Any] = {}     # memoria por familia + visibilidad del repo, por llamada
        for v in verdicts:
            org_id = v.get("org_id") or org_id
            category = v["category"]
            actuator = self.actuators.get(category)
            if actuator is None:
                counts["skipped"] += 1
                continue
            ctx = self._context_for(user_id, v, memo)
            proposal = actuator.propose(v, ctx)
            if (proposal is None and category == "maintenance" and self._ai_repair is not None
                    and ctx.get("file")):
                codehost = self._codehost_factory(v.get("org_id"), user_id)
                source = codehost.read_file(ctx["file"])
                if source:
                    proposal = self._ai_repair.propose(v, {**ctx, "test_source": source})
            if proposal is None:
                counts["skipped"] += 1
                continue
            proposals.append({
                "triage_verdict_id": v["verdict_id"], "kind": proposal.kind,
                "payload": proposal.payload, "summary": proposal.summary,
            })
        if proposals and org_id:
            saved = self.actions_repo.save_action_counts(user_id=user_id, org_id=org_id,
                                                         run_id=run_id, actions=proposals)
            counts.update(saved)
            counts["skipped"] += len(proposals) - sum(saved.values())
        return counts

    def _context_for(self, user_id: str, verdict: Dict[str, Any],
                     memo: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        ctx: Dict[str, Any] = {"test_name": verdict.get("test_name")}
        category = verdict["category"]
        if category == "real" and verdict.get("defect_family_id"):
            fam = self.repo.get_family_with_failures(
                user_id=user_id, defect_id=verdict["defect_family_id"]
            )
            if fam:
                ctx["family"] = fam.get("family") or {}
                ctx["failures"] = fam.get("failures") or []
            memory = self._family_memory(user_id, verdict, {} if memo is None else memo)
            if memory is not None:
                ctx["memory"] = memory
        elif category == "maintenance" and verdict.get("failure_id"):
            sh = self.repo.get_selfheal_context(user_id=user_id, failure_id=verdict["failure_id"])
            if sh:
                ctx.update(sh)
        return ctx

    def _family_memory(self, user_id: str, verdict: Dict[str, Any], memo: Dict[str, Any]):
        """Lo que el equipo sabe de la familia, para el ticket. Solo si el repo donde se
        abrirá el issue es PRIVADO (en uno público lo leería cualquiera). Una carga por
        familia y una consulta de visibilidad por llamada. Best-effort."""
        org_id, family_id = verdict.get("org_id"), verdict["defect_family_id"]
        if self._memory_fn is None or not org_id:
            return None
        if "private" not in memo:
            try:
                memo["private"] = repo_is_private(self._codehost_factory(org_id, user_id))
            except Exception:  # noqa: BLE001 — sin GitHub configurado: no hay dónde publicar
                memo["private"] = False
        if not memo["private"]:
            return None
        if family_id not in memo:
            try:
                found = self._memory_fn(user_id=user_id, org_id=org_id, family_ids=[family_id],
                                        project=verdict.get("project"))
            except Exception:  # noqa: BLE001 — el ticket se propone igual sin memoria
                logger.exception("memoria no disponible para el ticket")
                found = []
            memo[family_id] = found[0] if found else None
        return memo[family_id]

    def approve_action(self, *, user_id: str, action_id: str) -> Dict[str, Any]:
        action = self.actions_repo.get_action(user_id=user_id, action_id=action_id)
        if action is None or action.get("status") == "rejected":
            return {"approved": False, "materialized": False, "artifact_ref": None}
        if action.get("status") == "materialized":
            return {"approved": True, "materialized": True,
                    "artifact_ref": action.get("artifact_ref")}
        if action.get("status") == "proposed":
            if not self.actions_repo.approve_action(user_id=user_id, action_id=action_id):
                # carrera: alguien más cambió el estado; re-leer
                action = self.actions_repo.get_action(user_id=user_id, action_id=action_id)
                if action is None or action.get("status") not in ("approved", "materialized"):
                    return {"approved": False, "materialized": False, "artifact_ref": None}
                if action.get("status") == "materialized":
                    return {"approved": True, "materialized": True,
                            "artifact_ref": action.get("artifact_ref")}
        # status == 'approved' aquí — reclamar la materialización de forma atómica
        if not self.actions_repo.mark_materializing(user_id=user_id, action_id=action_id):
            # otra request ya está materializando / lo hizo; re-leer
            action = self.actions_repo.get_action(user_id=user_id, action_id=action_id)
            if action and action.get("status") == "materialized":
                return {"approved": True, "materialized": True,
                        "artifact_ref": action.get("artifact_ref")}
            return {"approved": True, "materialized": False, "artifact_ref": None}
        codehost = self._codehost_factory(action["org_id"], user_id)
        try:
            ref = self._materialize(action, codehost)
        except Exception:
            try:
                self.actions_repo.revert_to_approved(user_id=user_id, action_id=action_id)
            except Exception:
                logger.exception("revert_to_approved falló tras error de materialización de %s", action_id)
            raise
        if ref is None:
            # self_heal degradó (sin file o locator no casa): revertir a approved (reintentable)
            self.actions_repo.revert_to_approved(user_id=user_id, action_id=action_id)
            logger.warning("self_heal de la acción %s no produjo PR (sin file o locator no casa)",
                           action_id)
            return {"approved": True, "materialized": False, "artifact_ref": None}
        ok = self.actions_repo.materialize_action(user_id=user_id, action_id=action_id, artifact_ref=ref)
        return {"approved": True, "materialized": ok, "artifact_ref": ref}

    def _materialize(self, action: Dict[str, Any], codehost: CodeHost) -> Optional[str]:
        payload = action.get("payload") or {}
        marker = f"mnemo:action:{action['id']}"
        if action["kind"] == "ticket":
            return codehost.create_issue(
                title=payload.get("title", ""), body=payload.get("body", ""),
                labels=payload.get("labels", []), marker=marker,
            )
        if action["kind"] == "quarantine":
            dt = payload.get("debt_ticket") or {}
            return codehost.create_issue(
                title=dt.get("title", ""), body=dt.get("body", ""),
                labels=dt.get("labels", []), marker=marker,
            )
        if action["kind"] == "self_heal":
            file_path = payload.get("file")
            if not file_path:
                return None  # sin file no se puede localizar el test → degrada
            return codehost.open_draft_pr(
                title=action.get("summary") or "Self-heal de locator",
                body=_self_heal_body(payload),
                file_path=file_path,
                old_str=payload.get("broken_locator", ""),
                new_str=payload.get("suggested_locator", ""),
                marker=marker,
            )
        raise ValueError(f"_materialize: unknown action kind {action['kind']!r}")

    def reject_action(self, *, user_id: str, action_id: str, reason: str = "") -> bool:
        return self.actions_repo.reject_action(user_id=user_id, action_id=action_id, reason=reason)
