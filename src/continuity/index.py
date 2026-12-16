"""El índice de continuidad: ¿cuánto de este proyecto sabe Mnemo?

Determinista y 100% SQL — el mismo principio que el acta de release: determinismo
donde firmo. El LLM no participa en nada que acabe dentro del payload firmado.

Los pesos son opinables y recalibrables (viven aquí, no en una migración) y viajan
DENTRO del acta: dos actas con pesos distintos siguen siendo comparables porque
cada una lleva los suyos.
"""
from typing import Any, Dict, List, Optional

from src.db.pool import get_pool

# Por qué estos pesos: la memoria de defectos es el foso —lo que una wiki no sabe—
# así que se lleva el mayor; la razón de las etiquetas y el oficio son el saber
# tácito y el operativo, equiparables entre sí; reglas_respaldadas depende de que
# haya dominios documentados, más indirecto, y se lleva el menor.
WEIGHTS = {"memoria_defectos": 0.35, "razon_etiquetas": 0.25,
           "oficio": 0.25, "reglas_respaldadas": 0.15}

LABELS = {"memoria_defectos": "Memoria de defectos",
          "razon_etiquetas": "El porqué de las etiquetas",
          "oficio": "Oficio del proyecto",
          "reglas_respaldadas": "Reglas con respaldo"}

OFICIO_KINDS = ("runbook", "dato_prueba", "contacto", "decision")

# Calidad mínima para contar (el índice no puede inflarse con notas vacías):
#  - una razón de etiqueta explica algo a partir de ~20 caracteres («prueba» no);
#  - un tipo de oficio cuenta si al menos un item tiene contenido (reto o enfoque),
#    no solo un título;
#  - con menos de 2 dimensiones medibles no hay índice: sería una dimensión
#    disfrazada de nota global (4 notas de oficio en un proyecto sin runs daban 100).
MIN_RAZON_CHARS = 20
MIN_CONTENIDO_CHARS = 40
MIN_DIMENSIONES_MEDIBLES = 2

# Valor por defecto de defect_families.label: la familia existe pero nadie la ha
# triado todavía. No cuenta como etiqueta humana.
UNLABELED = "unknown"

# «Recurrente» = la familia falló en al menos MIN_RUNS_RECURRENTE runs DISTINTOS
# del proyecto (auditoría 23-nov, #19). occurrence_count suma un fallo por test y
# es de toda la org: un único run con 30 tests caídos por el mismo error de
# entorno contaba como recurrente en la dimensión de más peso. El criterio viaja
# en la dimensión (y por tanto en el acta firmada): las actas emitidas antes no lo
# llevan, y así se distinguen las que contaban fallos de las que cuentan runs.
MIN_RUNS_RECURRENTE = 2
RECURRENCE_CRITERION = "runs_distintos_del_proyecto>=2"

# Familias del proyecto: las que tienen ≥1 fallo en runs de ese proyecto. Una
# familia puede pertenecer a varios proyectos y cuenta en todos; run_count son
# los runs distintos DE ESTE proyecto en los que aparece.
_Q_FAMILIAS = """
    select df.id, df.label, df.occurrence_count,
           (select count(distinct fl.run_id) from public.failures fl
            join public.test_runs tr on tr.id = fl.run_id
            where fl.defect_family_id = df.id
              and tr.org_id = %(org)s and tr.project = %(proj)s) as run_count,
           exists (select 1 from public.qa_knowledge k
                   where k.defect_family_id = df.id and k.org_id = df.org_id
                     and k.project = %(proj)s and k.kind = 'leccion'
                     and k.status = 'activo') as con_conocimiento,
           coalesce((select length(btrim(coalesce(tc.reason, ''))) >= %(min_razon)s
                     from public.triage_corrections tc
                     where tc.family_id = df.id and tc.org_id = df.org_id and tc.human_category = df.label
                     order by tc.corrected_at desc, tc.id desc limit 1), false) as con_razon
    from public.defect_families df
    where df.scope = 'org' and df.org_id = %(org)s
      and exists (select 1 from public.failures fl
                  join public.test_runs tr on tr.id = fl.run_id
                  where fl.defect_family_id = df.id
                    and tr.org_id = %(org)s and tr.project = %(proj)s)
"""

_Q_KINDS = """
    select kind, count(*) as n,
           count(*) filter (where length(btrim(coalesce(challenge, '') || coalesce(approach, '')))
                                  >= %(min_contenido)s) as con_contenido
    from public.qa_knowledge
    where org_id = %(org)s and project = %(proj)s and status = 'activo'
    group by kind
"""

# El respaldo es del MISMO proyecto: el índice mide lo que el proyecto tiene
# documentado, así que una lección genérica de la org no lo cubre (coherente con
# excluir project IS NULL). Un item sin domain cuenta en el denominador y no puede
# estar respaldado — documentar el dominio es parte de la continuidad.
_Q_REGLAS = """
    select count(*) as den,
           count(*) filter (where k.domain is not null and exists (
               select 1 from public.qa_knowledge l
               where l.org_id = %(org)s and l.project = %(proj)s
                 and l.status = 'activo' and l.domain = k.domain
                 and l.kind in ('leccion','patron'))) as num
    from public.qa_knowledge k
    where k.org_id = %(org)s and k.project = %(proj)s and k.status = 'activo'
      and k.kind in ('regla_negocio','riesgo')
"""

_Q_DOMINIOS = """
    select count(distinct domain) as n from public.qa_knowledge
    where org_id = %(org)s and project = %(proj)s and status = 'activo'
      and domain is not null
"""

_Q_PROJECTS = """
    select distinct project from (
        select tr.project from public.test_runs tr
        where tr.org_id = %(org)s and tr.project is not null
        union
        select k.project from public.qa_knowledge k
        where k.org_id = %(org)s and k.project is not null
    ) p order by 1
"""


def _dim(key: str, num: int, den: int) -> Dict[str, Any]:
    ratio = round(num / den, 4) if den else None
    return {"key": key, "label": LABELS[key], "num": num, "den": den,
            "ratio": ratio, "weight": WEIGHTS[key]}


def recurrentes(fams: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Familias que fallaron en ≥ MIN_RUNS_RECURRENTE runs distintos del proyecto."""
    return [f for f in fams if (f.get("run_count") or 0) >= MIN_RUNS_RECURRENTE]


def _dim_memoria(fams: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Memoria de defectos: de las recurrentes, cuántas tienen conocimiento."""
    rec = recurrentes(fams)
    return {**_dim("memoria_defectos", sum(1 for f in rec if f["con_conocimiento"]), len(rec)),
            "criterio": RECURRENCE_CRITERION}


def _aggregate(dimensions: List[Dict[str, Any]]) -> Optional[int]:
    """Media ponderada sobre las dimensiones CON denominador; sin ninguna → None
    («sin datos suficientes»), nunca un 0 ni un 100 inventados."""
    usables = [d for d in dimensions if d["den"] > 0]
    if len(usables) < MIN_DIMENSIONES_MEDIBLES:
        return None
    total = sum(d["weight"] for d in usables)
    if total == 0:
        return None
    return round(100 * sum(d["weight"] * d["ratio"] for d in usables) / total)


def _is_member(cur, org_id: str, user_id: str) -> bool:
    cur.execute("select exists(select 1 from public.memberships"
                " where org_id=%s and user_id=%s) as ok", (org_id, user_id))
    return bool(cur.fetchone()["ok"])


def list_projects(*, user_id: str, org_id: str) -> List[str]:
    """Proyectos con runs o con conocimiento. [] si no es miembro."""
    with get_pool().connection() as conn, conn.cursor() as cur:
        if not _is_member(cur, org_id, user_id):
            return []
        cur.execute(_Q_PROJECTS, {"org": org_id})
        return [r["project"] for r in cur.fetchall()]


def compute_index(*, user_id: str, org_id: str, project: str) -> Optional[Dict[str, Any]]:
    """Índice de continuidad del proyecto. None si el usuario no es miembro.

    Solo lecturas: llamarlo no cambia nada, y el mismo estado da siempre el mismo
    número (por eso puede ir dentro de un acta firmada)."""
    with get_pool().connection() as conn, conn.cursor() as cur:
        cur.execute("set transaction isolation level repeatable read, read only")
        return read_index(cur, user_id=user_id, org_id=org_id, project=project)


def read_index(cur, *, user_id: str, org_id: str, project: str) -> Optional[Dict[str, Any]]:
    if not _is_member(cur, org_id, user_id):
        return None
    from src.knowledge.repository import KINDS  # import local: evita un ciclo

    params = {"org": org_id, "proj": project, "min_razon": MIN_RAZON_CHARS,
              "min_contenido": MIN_CONTENIDO_CHARS}
    cur.execute(_Q_FAMILIAS, params)
    fams = cur.fetchall()
    cur.execute(_Q_KINDS, params)
    kinds_rows = cur.fetchall()
    por_kind = {r["kind"]: r["n"] for r in kinds_rows}
    con_contenido = {r["kind"]: r["con_contenido"] for r in kinds_rows}
    cur.execute(_Q_REGLAS, params)
    reglas = cur.fetchone()
    cur.execute(_Q_DOMINIOS, params)
    dominios = cur.fetchone()["n"]

    # "Etiquetada" = alguien la miró y decidió. label es NOT NULL con default
    # 'unknown', así que el default NO es una etiqueta humana: contarlo como tal
    # metería en el denominador familias que nadie ha triado y hundiría el índice
    # por algo que no es un fallo de documentación.
    etiquetadas = [f for f in fams if f["label"] != UNLABELED]
    dimensions = [
        _dim_memoria(fams),
        _dim("razon_etiquetas",
             sum(1 for f in etiquetadas if f["con_razon"]), len(etiquetadas)),
        _dim("oficio",
             sum(1 for k in OFICIO_KINDS if con_contenido.get(k, 0) > 0), len(OFICIO_KINDS)),
        _dim("reglas_respaldadas", reglas["num"], reglas["den"]),
    ]
    return {
        "score": _aggregate(dimensions),
        "dimensions": dimensions,
        "inventario": {
            "familias": len(fams),
            "familias_con_leccion": sum(1 for f in fams if f["con_conocimiento"]),
            "conocimiento_por_kind": {k: por_kind.get(k, 0) for k in sorted(KINDS)},
            "dominios": dominios,
            "etiquetas": len(etiquetadas),
            "etiquetas_con_razon": sum(1 for f in etiquetadas if f["con_razon"]),
        },
    }
