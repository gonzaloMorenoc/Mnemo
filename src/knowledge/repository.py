from typing import Any, Dict, List, Optional, Sequence

import psycopg
from pgvector import Vector
from psycopg.rows import dict_row

from src.config import DATABASE_URL, MAX_SEMANTIC_DISTANCE
from src.db.pool import get_pool
from src.defects.embedder import get_shared_embedder
from src.knowledge.insights import load_insights, load_window
from src.testplan.regression import recommend
from src.knowledge.chunk_store import chunk_embeddings, chunks_table_exists, replace_chunks, search_sql
from src.knowledge.chunking import embedding_text  # noqa: F401 — re-export histórico

# Los 7 primeros son conocimiento sobre el PRODUCTO y sus fallos. Los 4 últimos son el
# OFICIO del proyecto — lo que se va con el senior y antes no tenía dónde vivir
# (auditoría 12-ago, H3). El CHECK de la BD (migración 027) lleva esta misma lista.
_KINDS = {"regla_negocio", "flujo", "riesgo", "glosario", "leccion", "reto", "patron",
          "runbook", "dato_prueba", "contacto", "decision"}
_STATUSES = {"activo", "obsoleto"}
# Whitelist de columnas editables (los nombres van al SQL → nunca del cliente sin pasar por aquí)
_EDITABLE = ("kind", "title", "challenge", "approach", "outcome", "domain",
             "tags", "project", "status")

KINDS = _KINDS  # export público (el refine valida el kind que propone el LLM)

_INSERT_COLS = ("org_id, kind, title, challenge, approach, outcome, domain, tags, project,"
                " source, confidence, source_url, defect_family_id, run_id, created_by,"
                " embedding")


def insert_qa_knowledge(cur, *, org_id: str, kind: str, title: str,
                        challenge: Optional[str], approach: Optional[str],
                        outcome: Optional[str], domain: Optional[str],
                        tags: Optional[Sequence[str]], project: Optional[str],
                        source: str, confidence: str, defect_family_id: Optional[str],
                        run_id: Optional[str], created_by: str, embedding,
                        source_url: Optional[str] = None) -> Dict[str, Any]:
    """INSERT en qa_knowledge sobre un cursor dado. NO hace commit ni comprueba membership:
    lo hace el llamador. Se extrae de create_item para poder insertar dentro de la MISMA
    transacción que la aprobación de una propuesta (atomicidad). Valida el kind."""
    if kind not in _KINDS:
        raise ValueError(f"kind inválido: {kind}")
    _assert_same_org(cur, org_id=org_id, defect_family_id=defect_family_id, run_id=run_id)
    cur.execute(
        f"insert into public.qa_knowledge ({_INSERT_COLS})"
        " values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
        " returning id, kind, title, domain, tags, confidence, created_at, revision",
        (org_id, kind, title, challenge, approach, outcome, domain, list(tags or []),
         project, source, confidence, source_url, defect_family_id, run_id, created_by,
         embedding),
    )
    return cur.fetchone()


def _assert_same_org(cur, *, org_id: str, defect_family_id: Optional[str],
                     run_id: Optional[str]) -> None:
    """Un item solo puede apuntar a una familia o a un run de SU organización. La FK
    no lo garantiza: sin esto, quien conociera el UUID de una familia ajena la marcaba
    como «con conocimiento» en el índice de continuidad (firmado) de otra org. El
    mensaje es el mismo exista o no la referencia: no sirve de oráculo de UUIDs."""
    for tabla, ref in (("defect_families", defect_family_id), ("test_runs", run_id)):
        if not ref:
            continue
        cur.execute(f"select exists(select 1 from public.{tabla}"
                    " where id::text = %s and org_id = %s) as ok", (str(ref), org_id))
        if not cur.fetchone()["ok"]:
            raise ValueError("la referencia no pertenece a la organización")


class RevisionConflict(Exception):
    """Otra persona guardó una revisión más reciente."""


class QaKnowledgeRepository:
    def __init__(self, db_url: str = DATABASE_URL, embedder=None):
        self.db_url = db_url
        self.embedder = embedder or get_shared_embedder()

    def _connect(self) -> psycopg.Connection:
        return get_pool().connection()

    def _is_member(self, cur, org_id: str, user_id: str) -> bool:
        cur.execute("select exists(select 1 from public.memberships"
                    " where org_id=%s and user_id=%s) as ok", (org_id, user_id))
        return bool(cur.fetchone()["ok"])

    def create_item(self, *, user_id: str, org_id: str, kind: str, title: str,
                    challenge: Optional[str] = None, approach: Optional[str] = None,
                    outcome: Optional[str] = None, domain: Optional[str] = None,
                    tags: Optional[Sequence[str]] = None, project: Optional[str] = None,
                    source: str = "manual", confidence: str = "confirmado",
                    defect_family_id: Optional[str] = None, run_id: Optional[str] = None,
                    source_url: Optional[str] = None) -> Optional[Dict[str, Any]]:
        if kind not in _KINDS:
            raise ValueError(f"kind inválido: {kind}")
        emb = Vector(list(self.embedder.embed(embedding_text(title, challenge, approach))))
        chunks = chunk_embeddings(self.embedder, title, challenge, approach)
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return None
            row = insert_qa_knowledge(
                cur, org_id=org_id, kind=kind, title=title, challenge=challenge,
                approach=approach, outcome=outcome, domain=domain, tags=tags, project=project,
                source=source, confidence=confidence, defect_family_id=defect_family_id,
                run_id=run_id, created_by=user_id, embedding=emb, source_url=source_url,
            )
            if chunks:  # texto largo: un embedding por fragmento (auditoría 23-nov, #9)
                replace_chunks(cur, knowledge_id=row["id"], org_id=org_id, embeddings=chunks)
            conn.commit()
            return dict(row)

    def list_items(self, *, user_id: str, org_id: str, kind: Optional[str] = None,
                   domain: Optional[str] = None, project: Optional[str] = None,
                   status: Optional[str] = None,
                   defect_family_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """Hojeo: muestra TODOS los status por defecto (los obsoletos, marcados);
        el filtro de 'solo activos' es cosa de los read-paths de RAG/búsqueda."""
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return []
            q = ("select id, kind, title, challenge, approach, outcome, domain, tags, project,"
                 " source, confidence, source_url, status, created_by, created_at, updated_at, revision"
                 " from public.qa_knowledge where org_id=%s")
            params: list = [org_id]
            if kind:
                q += " and kind=%s"; params.append(kind)
            if domain:
                q += " and domain=%s"; params.append(domain)
            if project:
                q += " and project=%s"; params.append(project)
            if status:
                q += " and status=%s"; params.append(status)
            if defect_family_id:
                q += " and defect_family_id=%s"; params.append(defect_family_id)
            q += " order by created_at desc limit 200"
            cur.execute(q, tuple(params))
            return [dict(r) for r in cur.fetchall()]

    def update_item(self, *, user_id: str, org_id: str, item_id: str,
                    fields: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Edita un item. Autoridad en el WHERE (estilo CAS, como actions): el AUTOR
        puede editar lo suyo; owner/admin cualquier item de la org. Recalcula el
        embedding si cambia el contenido semántico (title/challenge/approach) — si no,
        la búsqueda semántica serviría vectores obsoletos. El embedding se calcula
        FUERA de la transacción. None = no existe / sin permiso."""
        updates = {k: v for k, v in fields.items() if k in _EDITABLE}
        if any(updates.get(key, True) is None for key in ("kind", "status", "title", "tags")):
            raise ValueError("tipo, título, etiquetas y estado no admiten null")
        if not updates:
            raise ValueError("nada que actualizar")
        if "kind" in updates and updates["kind"] not in _KINDS:
            raise ValueError(f"kind inválido: {updates['kind']}")
        if "status" in updates and updates["status"] not in _STATUSES:
            raise ValueError(f"status inválido: {updates['status']}")

        current = self.get_item(user_id=user_id, org_id=org_id, item_id=item_id)
        if current is None:
            return None
        revision = fields.get("expected_revision") or current.get("revision", 1)
        if revision != current.get("revision", 1):
            raise RevisionConflict()
        emb = None
        chunks: List[Vector] = []
        if {"title", "challenge", "approach"} & updates.keys():
            merged = {**current, **updates}
            emb = Vector(list(self.embedder.embed(embedding_text(
                merged.get("title") or "", merged.get("challenge"), merged.get("approach")))))
            chunks = chunk_embeddings(self.embedder, merged.get("title") or "",
                                      merged.get("challenge"), merged.get("approach"))

        cols = list(updates.keys())  # nombres de la whitelist _EDITABLE → sin inyección
        set_sql = ", ".join(f"{c}=%s" for c in cols)
        params: List[Any] = [list(updates[c]) if c == "tags" else updates[c] for c in cols]
        if emb is not None:
            set_sql += ", embedding=%s"
            params.append(emb)
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("select set_config('mnemo.editor', %s, true)", (user_id,))
            cur.execute(
                f"update public.qa_knowledge k set {set_sql}, updated_at=now()"
                " where k.id=%s and k.org_id=%s and k.revision=%s"
                " and exists(select 1 from public.memberships where org_id=k.org_id and user_id=%s)"
                "   and (k.created_by=%s or exists(select 1 from public.memberships m"
                "     where m.org_id=k.org_id and m.user_id=%s and m.role in ('owner','admin')))"
                " returning id, kind, title, challenge, approach, outcome, domain, tags,"
                " project, source, confidence, status, created_at, updated_at, revision",
                (*params, item_id, org_id, revision, user_id, user_id, user_id),
            )
            row = cur.fetchone()
            if not row:
                cur.execute("select revision from public.qa_knowledge where org_id=%s and id=%s",
                            (org_id, item_id))
                latest = cur.fetchone()
                if latest and latest["revision"] != revision:
                    raise RevisionConflict()
            if row and emb is not None:
                # El contenido cambió: los fragmentos viejos describen otro texto.
                replace_chunks(cur, knowledge_id=item_id, org_id=org_id, embeddings=chunks)
            conn.commit()
            return dict(row) if row else None

    @staticmethod
    def _can_review(cur, user_id, org_id, project):
        cur.execute("select 1 from public.projects p join public.memberships m on m.org_id=p.org_id"
                    " where p.org_id=%s and p.key=%s and m.user_id=%s", (org_id, project, user_id))
        return cur.fetchone() is not None

    def regression(self, *, user_id, org_id, project, story, changes, limit):
        with self._connect() as conn, conn.cursor() as cur:
            if not self._can_review(cur, user_id, org_id, project):
                return None
            items, results, partial = load_window(cur, org_id=org_id, project=project)
        return recommend(items, results, project=project, story=story, changes=changes,
                         limit=limit, partial=partial)

    def insights(self, *, user_id: str, org_id: str, project: str, days: int):
        with self._connect() as conn, conn.cursor() as cur:
            if not self._can_review(cur, user_id, org_id, project):
                return None
            return load_insights(cur, org_id=org_id, project=project, days=days)

    def revisions(self, *, user_id: str, org_id: str, item_id: str):
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                "select h.revision, h.recorded_at, h.actor_id, h.content"
                " from public.knowledge_revisions h join public.qa_knowledge k on k.id=h.knowledge_id"
                " where k.org_id=%s and k.id=%s and exists (select 1 from public.memberships m"
                " where m.org_id=k.org_id and m.user_id=%s) order by h.revision desc",
                (org_id, item_id, user_id))
            return [dict(row) for row in cur.fetchall()]

    def delete_item(self, *, user_id: str, org_id: str, item_id: str) -> bool:
        """Borrado duro (para errores). Misma autoridad que update (autor u owner/admin)."""
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                "delete from public.qa_knowledge k"
                " where k.id=%s and k.org_id=%s"
                "   and (k.created_by=%s or exists(select 1 from public.memberships m"
                "     where m.org_id=k.org_id and m.user_id=%s and m.role in ('owner','admin')))",
                (item_id, org_id, user_id, user_id),
            )
            ok = cur.rowcount > 0
            conn.commit()
        return ok

    def get_item(self, *, user_id: str, org_id: str, item_id: str) -> Optional[Dict[str, Any]]:
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return None
            # Columnas explícitas (NUNCA `select *`): el `embedding vector(384)` vuelve
            # como numpy.ndarray y rompe la serialización JSON de la respuesta (500).
            cur.execute(
                "select id, kind, title, challenge, approach, outcome, domain, tags,"
                " project, source, confidence, source_url, defect_family_id, run_id,"
                " created_by, created_at, updated_at, status, revision"
                " from public.qa_knowledge where id=%s and org_id=%s",
                (item_id, org_id),
            )
            row = cur.fetchone()
            return dict(row) if row else None

    def search_semantic(self, *, user_id: str, org_id: str,
                        query_embedding: Sequence[float], k: int = 8,
                        project: Optional[str] = None) -> List[Dict[str, Any]]:
        with self._connect() as conn, conn.cursor() as cur:
            if not self._is_member(cur, org_id, user_id):
                return []
            q = Vector(list(query_embedding))
            # Corte por distancia: sin él, el top-k devolvía ruido cuando no había
            # nada relevante y el LLM respondía desde ese ruido (auditoría 12-ago, H2).
            # Con la migración 033, la distancia de un item es la de su fragmento
            # más cercano: el final de un texto largo también es buscable (#9).
            cur.execute(search_sql(with_chunks=chunks_table_exists(cur)),
                        {"org": org_id, "q": q, "max_dist": MAX_SEMANTIC_DISTANCE, "k": k,
                         "proj": project})
            return [dict(r) for r in cur.fetchall()]
