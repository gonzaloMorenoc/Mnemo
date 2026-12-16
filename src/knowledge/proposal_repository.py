"""Acceso a datos de las propuestas de conocimiento (public.knowledge_proposals).

El pooler hace BYPASS de RLS → cada método valida membership en la capa de app
(la RLS de la tabla es solo defensa en profundidad). La aprobación es atómica:
CAS del estado + INSERT en qa_knowledge en la MISMA transacción.
"""
from typing import Any, Dict, List, Optional, Sequence

import psycopg
from pgvector import Vector

from src.config import DATABASE_URL
from src.db.pool import get_pool
from src.defects.embedder import get_shared_embedder
from src.knowledge.chunk_store import chunk_embeddings, replace_chunks
from src.knowledge.repository import embedding_text, insert_qa_knowledge

# Familias que necesitan una propuesta nueva: sin lección en memoria Y sin ninguna
# propuesta previa (ni pendiente, ni aprobada, ni rechazada → no resucita lo descartado).
# El run_id sale del fallo más reciente de la familia (trazabilidad honesta).
_CANDIDATE_WHERE = """
    from public.defect_families f
    where f.org_id = %(org)s
      and not exists (select 1 from public.qa_knowledge k
                      where k.org_id = %(org)s and k.defect_family_id = f.id
                        and k.status = 'activo')
      and not exists (select 1 from public.knowledge_proposals p
                      where p.defect_family_id = f.id)
"""

_PROPOSAL_COLS = ("id, org_id, defect_family_id, run_id, kind, title, challenge, approach,"
                  " domain, outcome, tags, status, created_at,"
                  " source, external_ref, external_url, project")


class KnowledgeProposalRepository:
    def __init__(self, db_url: str = DATABASE_URL, embedder=None):
        if not db_url:
            raise RuntimeError("DATABASE_URL must be configured for Mnemo persistence")
        self.db_url = db_url
        self.embedder = embedder or get_shared_embedder()

    def _connect(self) -> psycopg.Connection:
        return get_pool().connection()

    def _is_member(self, cur, org_id: str, user_id: str) -> bool:
        cur.execute("select exists(select 1 from public.memberships"
                    " where org_id=%s and user_id=%s) as ok", (org_id, user_id))
        return bool(cur.fetchone()["ok"])

    def _rows(self, cur) -> List[Dict[str, Any]]:
        return self._rows_from(cur.fetchall())

    def _rows_from(self, raw) -> List[Dict[str, Any]]:
        return [
            {"id": str(r["id"]), "org_id": str(r["org_id"]),
             # Guard de None: los imports no tienen familia (str(None) = "None" → uuid roto)
             "defect_family_id": str(r["defect_family_id"]) if r["defect_family_id"] else None,
             "run_id": str(r["run_id"]) if r["run_id"] else None,
             "kind": r["kind"], "title": r["title"], "challenge": r["challenge"],
             "approach": r["approach"], "domain": r["domain"], "outcome": r["outcome"],
             "tags": r["tags"], "status": r["status"],
             "created_at": r["created_at"].isoformat() if r["created_at"] else None,
             "source": r["source"], "external_ref": r["external_ref"],
             "external_url": r["external_url"], "project": r["project"]}
            for r in raw
        ]

    def candidate_families(self, *, user_id: str, org_id: str, limit: int = 5,
                           family_ids: Optional[Sequence[str]] = None) -> List[Dict[str, Any]]:
        """Familias sin lección ni propuesta previa (org-scoped + membership).

        Si se pasa `family_ids`, se intersecta con las candidatas de ESTA org (una
        familia de otra org no aparece → anti confused-deputy). [] si no es miembro."""
        params: Dict[str, Any] = {"org": org_id, "limit": limit}
        where = _CANDIDATE_WHERE
        if family_ids is not None:
            where += " and f.id = any(%(ids)s::uuid[])"
            params["ids"] = list(family_ids)
        sql = ("select f.id, f.title, f.occurrence_count,"
               " (select fa.run_id from public.failures fa where fa.defect_family_id = f.id"
               "  order by fa.created_at desc limit 1) as run_id"
               f" {where} order by f.occurrence_count desc nulls last limit %(limit)s")
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return []
            cur.execute(sql, params)
            return [{"id": str(r["id"]), "title": r["title"],
                     "occurrence_count": r["occurrence_count"],
                     "run_id": str(r["run_id"]) if r["run_id"] else None}
                    for r in cur.fetchall()]

    def count_candidate_families(self, *, user_id: str, org_id: str) -> int:
        """Cuántas familias siguen sin lección ni propuesta (para `remaining`)."""
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return 0
            cur.execute(f"select count(*) as n {_CANDIDATE_WHERE}", {"org": org_id})
            return int(cur.fetchone()["n"])

    def list_proposals(self, *, user_id: str, org_id: str,
                       status: str = "pending") -> List[Dict[str, Any]]:
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return []
            cur.execute(f"select {_PROPOSAL_COLS} from public.knowledge_proposals"
                        " where org_id=%s and status=%s order by created_at desc",
                        (org_id, status))
            return self._rows(cur)

    def upsert_proposal(self, *, user_id: str, org_id: str, defect_family_id: str,
                        run_id: Optional[str], created_by: str, kind: str, title: str,
                        challenge: Optional[str], approach: Optional[str],
                        domain: Optional[str], outcome: Optional[str],
                        tags: Sequence[str]) -> Optional[Dict[str, Any]]:
        """Crea/refresca una propuesta pendiente para la familia. `ON CONFLICT ... WHERE
        status='pending'`: si ya está aprobada/rechazada NO se toca (no resucita). None si
        no es miembro o si el conflicto no era pendiente (no-op)."""
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return None
            cur.execute(
                "insert into public.knowledge_proposals"
                " (org_id, defect_family_id, run_id, kind, title, challenge, approach,"
                "  domain, outcome, tags, created_by)"
                " select %s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s"
                # Defensa en profundidad: la familia debe pertenecer a la org (aunque el
                # único caller ya la saca de candidate_families, filtrada por org).
                " where exists (select 1 from public.defect_families f"
                "   where f.id=%s and f.org_id=%s)"
                " on conflict (defect_family_id) do update set"
                "  run_id=excluded.run_id, kind=excluded.kind, title=excluded.title,"
                "  challenge=excluded.challenge, approach=excluded.approach,"
                "  domain=excluded.domain, outcome=excluded.outcome, tags=excluded.tags"
                " where knowledge_proposals.status='pending'"
                f" returning {_PROPOSAL_COLS}",
                (org_id, defect_family_id, run_id, kind, title, challenge, approach,
                 domain, outcome, list(tags or []), created_by, defect_family_id, org_id),
            )
            rows = self._rows(cur)
            conn.commit()
            return rows[0] if rows else None

    _REFINABLE = {"kind", "title", "challenge", "approach", "domain", "outcome", "tags"}

    def upsert_import_proposal(self, *, user_id: str, org_id: str, created_by: str,
                               source: str, external_ref: str, external_url: str,
                               project: Optional[str], kind: str, title: str,
                               challenge: Optional[str], approach: Optional[str],
                               domain: Optional[str], outcome: Optional[str],
                               tags: Sequence[str]) -> Optional[Dict[str, Any]]:
        """Crea/refresca la propuesta de una ref externa. El conflict target REPITE el
        predicado del índice parcial (obligatorio para la inferencia — precedente:
        defects/repository run_uid). imported_at se sella también en el refresh (tope
        horario). Aprobada/rechazada → 0 filas (no resucita). `created` = xmax=0."""
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return None
            cur.execute(
                "insert into public.knowledge_proposals"
                " (org_id, kind, title, challenge, approach, domain, outcome, tags,"
                "  created_by, source, external_ref, external_url, project, imported_at)"
                " values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s, now())"
                " on conflict (org_id, external_ref, project) where external_ref is not null"
                " do update set kind=excluded.kind, title=excluded.title,"
                "  challenge=excluded.challenge, approach=excluded.approach,"
                "  domain=excluded.domain, outcome=excluded.outcome, tags=excluded.tags,"
                "  external_url=excluded.external_url,"
                "  imported_at=now()"
                " where knowledge_proposals.status='pending'"
                f" returning {_PROPOSAL_COLS}, (xmax = 0) as created",
                (org_id, kind, title, challenge, approach, domain, outcome,
                 list(tags or []), created_by, source, external_ref, external_url, project),
            )
            raw = cur.fetchall()
            conn.commit()
            if not raw:
                return None
            row = self._rows_from(raw)[0]
            return {**row, "created": bool(raw[0]["created"])}

    def page_ref_status(self, *, user_id: str, org_id: str,
                        external_ref: str, project: Optional[str] = None) -> Optional[str]:
        """Estado de la propuesta de una ref exacta, o None si no existe.

        Sirve a la transición de los imports ANTERIORES al seccionado, cuyo ref era
        la página entera (`confluence:123`, sin `#sección`)."""
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return None
            cur.execute("select status from public.knowledge_proposals"
                        " where org_id=%s and external_ref=%s and project is not distinct from %s", (org_id, external_ref, project))
            row = cur.fetchone()
            return row["status"] if row else None

    def delete_pending_by_ref(self, *, user_id: str, org_id: str,
                              external_ref: str, project: Optional[str] = None) -> bool:
        """Borra la propuesta PENDIENTE de una ref exacta. Devuelve si borró algo.

        Se BORRA en vez de marcarse rechazada: un 'rejected' sintético se leería
        después como decisión humana y bloquearía para siempre el import de esa
        página, porque la regla de transición salta las rechazadas."""
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return False
            cur.execute("delete from public.knowledge_proposals"
                        " where org_id=%s and external_ref=%s and project is not distinct from %s and status='pending'",
                        (org_id, external_ref, project))
            borradas = cur.rowcount
            conn.commit()
            return borradas > 0

    def get_proposal(self, *, user_id: str, proposal_id: str) -> Optional[Dict[str, Any]]:
        """Lectura por id, membership vía la org de la propia fila."""
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                f"select {_PROPOSAL_COLS} from public.knowledge_proposals p"
                " where p.id=%s and exists(select 1 from public.memberships m"
                "   where m.org_id=p.org_id and m.user_id=%s)",
                (proposal_id, user_id))
            rows = self._rows(cur)
            return rows[0] if rows else None

    def count_recent_imports(self, *, user_id: str, org_id: str) -> int:
        """Imports (inserts Y refrescos: imported_at se re-sella) de la última hora."""
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return 0
            cur.execute("select count(*) as n from public.knowledge_proposals"
                        " where org_id=%s and imported_at > now() - interval '1 hour'",
                        (org_id,))
            return int(cur.fetchone()["n"])

    def update_pending_fields(self, *, user_id: str, proposal_id: str,
                              fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Actualiza campos refinables de una propuesta PENDIENTE (miembro). Las claves
        pasan por whitelist → son seguras en el SQL; los valores van parametrizados."""
        bad = set(fields) - self._REFINABLE
        if bad:
            raise ValueError(f"campos no refinables: {sorted(bad)}")
        if not fields:
            return None
        sets = ", ".join(f"{k}=%s" for k in fields)
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                f"update public.knowledge_proposals p set {sets}"
                " where p.id=%s and p.status='pending'"
                "   and exists(select 1 from public.memberships m"
                "     where m.org_id=p.org_id and m.user_id=%s)"
                f" returning {_PROPOSAL_COLS}",
                (*fields.values(), proposal_id, user_id))
            rows = self._rows(cur)
            conn.commit()
            return rows[0] if rows else None

    def approve(self, *, user_id: str, proposal_id: str, kind: str, title: str,
                challenge: Optional[str], approach: Optional[str], domain: Optional[str],
                outcome: Optional[str], tags: Sequence[str]) -> Optional[Dict[str, Any]]:
        """Aprueba de forma ATÓMICA: CAS del estado (pending→approved, exige owner/admin) +
        INSERT en qa_knowledge en la MISMA conexión. El embedding se calcula ANTES de la
        transacción (no retener la transacción durante el cómputo del modelo). Doble clic →
        0 filas en el CAS → no-op. None si no es pendiente / no autorizado."""
        emb = Vector(list(self.embedder.embed(embedding_text(title, challenge, approach))))
        chunks = chunk_embeddings(self.embedder, title, challenge, approach)
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                "update public.knowledge_proposals p set status='approved',"
                "  approved_by=%s, approved_at=now()"
                " where p.id=%s and p.status='pending'"
                "   and exists(select 1 from public.memberships m"
                "     where m.org_id=p.org_id and m.user_id=%s and m.role in ('owner','admin'))"
                " returning p.org_id, p.defect_family_id, p.run_id,"
                "  p.source, p.external_url, p.project",
                (user_id, proposal_id, user_id),
            )
            row = cur.fetchone()
            if row is None:
                return None
            # El proyecto se hereda del run que destapó la familia (si lo hay); si no,
            # de la propuesta (imports: clave de proyecto del draft). Mantiene la
            # segmentación por proyecto/cliente en el hojeo y los filtros.
            project = None
            if row["run_id"]:
                cur.execute("select project from public.test_runs where id=%s",
                            (row["run_id"],))
                prow = cur.fetchone()
                project = prow["project"] if prow else None
            if project is None:
                project = row["project"]
            # source/confidence salen de la FILA (el request no puede spoofear la
            # procedencia). Import = contenido escrito por humanos → 'confirmado'.
            is_import = row["source"] != "auto_triage"
            item = insert_qa_knowledge(
                cur, org_id=str(row["org_id"]), kind=kind, title=title, challenge=challenge,
                approach=approach, outcome=outcome, domain=domain, tags=tags, project=project,
                source=row["source"],
                confidence="confirmado" if is_import else "inferido",
                source_url=row["external_url"],
                defect_family_id=str(row["defect_family_id"]) if row["defect_family_id"] else None,
                run_id=str(row["run_id"]) if row["run_id"] else None,
                created_by=user_id, embedding=emb,
            )
            if chunks:  # sección importada larga: buscable entera (auditoría 23-nov, #9)
                replace_chunks(cur, knowledge_id=item["id"], org_id=str(row["org_id"]),
                               embeddings=chunks)
            conn.commit()
            return dict(item)

    def reject(self, *, user_id: str, proposal_id: str, reason: str = "") -> bool:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                "update public.knowledge_proposals p set status='rejected', reject_reason=%s"
                " where p.id=%s and p.status='pending'"
                "   and exists(select 1 from public.memberships m"
                "     where m.org_id=p.org_id and m.user_id=%s and m.role in ('owner','admin'))",
                (reason, proposal_id, user_id),
            )
            ok = cur.rowcount > 0
            conn.commit()
        return ok
