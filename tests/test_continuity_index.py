"""El índice de continuidad: determinista, por proyecto, con denominadores honestos.

Integration: corre contra la BD real con fixtures propios y cleanup total.
"""
import os
import uuid

import psycopg
import pytest
from dotenv import load_dotenv

load_dotenv()

from src.continuity.index import compute_index, list_projects  # noqa: E402

DBURL = os.getenv("DATABASE_URL", "")
pytestmark = pytest.mark.integration

PROJ = "cont-proj"


@pytest.fixture()
def org_poblada():
    """Org con: 3 familias del proyecto (2 recurrentes, 1 con lección y razón),
    1 familia de OTRO proyecto (no debe contar), conocimiento del oficio (2 de 4
    kinds), 2 reglas (1 respaldada por una lección de su dominio) y 1 item con
    project NULL (no debe contar)."""
    if not DBURL:
        pytest.skip("DATABASE_URL not configured")
    user = str(uuid.uuid4())
    ids = {}
    with psycopg.connect(DBURL) as conn, conn.cursor() as cur:
        cur.execute("insert into auth.users (id, email, role, aud, created_at, updated_at)"
                    " values (%s,%s,'authenticated','authenticated',now(),now())",
                    (user, f"idx-{user[:8]}@test.internal"))
        # El trigger create_owner_membership da de alta al creador como owner.
        cur.execute("insert into public.organizations (name, created_by)"
                    " values (%s,%s) returning id", ("idx-org-" + user[:8], user))
        org = str(cur.fetchone()[0])

        def run(project):
            # source tiene CHECK con la lista de formatos soportados: 'junit' vale.
            cur.execute("insert into public.test_runs (org_id, project, source)"
                        " values (%s,%s,'junit') returning id", (org, project))
            return str(cur.fetchone()[0])

        def familia(occ, label="unknown"):
            # label es NOT NULL con default 'unknown' = «nadie la ha triado».
            cur.execute("insert into public.defect_families"
                        " (org_id, scope, signature, title, occurrence_count, label)"
                        " values (%s,'org',%s,%s,%s,%s) returning id",
                        (org, f"sig-{uuid.uuid4().hex[:8]}", "t", occ, label))
            return str(cur.fetchone()[0])

        def fallo(run_id, fam_id):
            cur.execute("insert into public.failures (run_id, org_id, defect_family_id,"
                        " test_name, message, fingerprint)"
                        " values (%s,%s,%s,'t','m',%s)",
                        (run_id, org, fam_id, uuid.uuid4().hex[:16]))

        r1, r2, r_otro = run(PROJ), run(PROJ), run("otro-proyecto")
        # fam_a: recurrente, etiquetada, con lección y con razón → suma en todo
        ids["fam_a"] = familia(3, label="real")
        # fam_b: recurrente, etiquetada, SIN lección y SIN razón
        ids["fam_b"] = familia(2, label="flaky")
        # fam_c: muchos fallos pero en UN solo run (no es recurrente: «recurrente»
        # cuenta runs distintos, no fallos) y SIN triar (label 'unknown') →
        # tampoco entra en el denominador de razon_etiquetas
        ids["fam_c"] = familia(30)
        # fam_otro: recurrente y etiquetada, pero de otro proyecto
        ids["fam_otro"] = familia(5, label="real")
        for f in ("fam_a", "fam_b", "fam_c"):
            fallo(r1, ids[f])
        for f in ("fam_a", "fam_b"):  # recurrentes: segundo run distinto del proyecto
            fallo(r2, ids[f])
        fallo(r1, ids["fam_c"])       # segundo fallo de fam_c, en el MISMO run
        fallo(r_otro, ids["fam_otro"])
        fallo(run("otro-proyecto"), ids["fam_otro"])

        cur.execute("insert into public.triage_corrections (org_id, family_id,"
                    " engine_category, human_category, reason, corrected_by)"
                    " values (%s,%s,'flaky','real','timeouts por runners fríos',%s)",
                    (org, ids["fam_a"], user))

        def kn(kind, project, domain=None, fam=None,
               approach="Cómo se hace, con el detalle que necesita quien llega."):
            cur.execute("insert into public.qa_knowledge (org_id, kind, title, domain,"
                        " project, created_by, defect_family_id, approach)"
                        " values (%s,%s,%s,%s,%s,%s,%s,%s)",
                        (org, kind, f"{kind}-item", domain, project, user, fam, approach))

        kn("leccion", PROJ, domain="pagos", fam=ids["fam_a"])  # respalda fam_a y el dominio pagos
        kn("runbook", PROJ)                                     # oficio 1/4
        kn("contacto", PROJ)                                    # oficio 2/4
        kn("regla_negocio", PROJ, domain="pagos")               # respaldada
        kn("riesgo", PROJ, domain="envios")                     # SIN respaldo
        kn("dato_prueba", None)                                 # project NULL: NO cuenta
        kn("decision", PROJ, approach="x")                      # solo un título: NO cuenta
        # Una razón de una palabra no explica nada: no cuenta como «con razón».
        cur.execute("insert into public.triage_corrections (org_id, family_id,"
                    " engine_category, human_category, reason, corrected_by)"
                    " values (%s,%s,'real','flaky','prueba',%s)", (org, ids["fam_b"], user))
        # «sin-runs»: solo cuatro notas de oficio, una por tipo. Antes daba 100.
        for k in ("runbook", "dato_prueba", "contacto", "decision"):
            kn(k, "sin-runs")
        conn.commit()
    yield {"org": org, "user": user}
    with psycopg.connect(DBURL) as conn, conn.cursor() as cur:
        cur.execute("delete from public.organizations where id=%s", (org,))
        cur.execute("delete from auth.users where id=%s", (user,))
        conn.commit()


def test_dimensiones_con_numeradores_y_denominadores_exactos(org_poblada):
    idx = compute_index(user_id=org_poblada["user"], org_id=org_poblada["org"], project=PROJ)
    dims = {d["key"]: d for d in idx["dimensions"]}
    # 2 recurrentes del proyecto (a, b); solo a tiene conocimiento vinculado
    assert (dims["memoria_defectos"]["num"], dims["memoria_defectos"]["den"]) == (1, 2)
    # 2 etiquetadas (a, b); solo a tiene una corrección con razón
    assert (dims["razon_etiquetas"]["num"], dims["razon_etiquetas"]["den"]) == (1, 2)
    # runbook + contacto presentes → 2/4
    assert (dims["oficio"]["num"], dims["oficio"]["den"]) == (2, 4)
    # regla en pagos respaldada; riesgo en envios sin respaldo → 1/2
    assert (dims["reglas_respaldadas"]["num"], dims["reglas_respaldadas"]["den"]) == (1, 2)


def test_score_es_la_media_ponderada_redondeada(org_poblada):
    idx = compute_index(user_id=org_poblada["user"], org_id=org_poblada["org"], project=PROJ)
    # las cuatro dimensiones dan 0,5 → 0,35*0,5 + 0,25*0,5 + 0,25*0,5 + 0,15*0,5 = 0,5
    assert idx["score"] == 50


def test_otro_proyecto_renormaliza_las_dimensiones_sin_datos(org_poblada):
    """«otro-proyecto» tiene 1 familia recurrente etiquetada sin lección ni razón, y
    CERO conocimiento propio:
      memoria 0/1 (0,35) · razon 0/1 (0,25) · oficio 0/4 (0,25) · reglas den 0 (fuera)
    → renormaliza sobre 0,85 con todos los numeradores a 0 → score 0, no null."""
    idx = compute_index(user_id=org_poblada["user"], org_id=org_poblada["org"],
                        project="otro-proyecto")
    dims = {d["key"]: d for d in idx["dimensions"]}
    assert dims["memoria_defectos"]["den"] == 1      # solo fam_otro
    assert dims["oficio"]["num"] == 0                # su conocimiento es de PROJ
    assert dims["reglas_respaldadas"]["den"] == 0    # excluida y renormalizada
    assert idx["score"] == 0                          # honesto: no sabe nada


def test_cuatro_notas_en_un_proyecto_sin_runs_no_son_un_indice(org_poblada):
    idx = compute_index(user_id=org_poblada["user"], org_id=org_poblada["org"], project="sin-runs")
    assert idx["score"] is None   # una sola dimensión medible: «sin datos suficientes»


def test_inventario(org_poblada):
    idx = compute_index(user_id=org_poblada["user"], org_id=org_poblada["org"], project=PROJ)
    inv = idx["inventario"]
    assert inv["familias"] == 3
    assert inv["familias_con_leccion"] == 1
    assert inv["conocimiento_por_kind"]["runbook"] == 1
    assert inv["conocimiento_por_kind"]["dato_prueba"] == 0   # el de project NULL no cuenta
    assert inv["dominios"] == 2                                # pagos, envios
    assert (inv["etiquetas_con_razon"], inv["etiquetas"]) == (1, 2)


def test_no_miembro_none(org_poblada):
    assert compute_index(user_id=str(uuid.uuid4()), org_id=org_poblada["org"],
                         project=PROJ) is None


def test_list_projects_une_runs_y_conocimiento(org_poblada):
    projects = list_projects(user_id=org_poblada["user"], org_id=org_poblada["org"])
    # «sin-runs» solo tiene conocimiento: también es un proyecto de la org.
    assert projects == ["cont-proj", "otro-proyecto", "sin-runs"]


def test_snapshot_project_scope_domain_and_latest_reason(org_poblada):
    from src.continuity.manifest import read_snapshot, compute_deposit
    from src.defects.repository import AssuranceRepository

    org, user = org_poblada["org"], org_poblada["user"]
    args = dict(user_id=user, org_id=org, project=PROJ)
    baseline = read_snapshot(**args)
    with psycopg.connect(DBURL) as conn:
        conn.execute("insert into public.qa_knowledge (org_id, project, kind, title, created_by, defect_family_id)"
                     " select org_id, 'otro-proyecto', 'leccion', 'Exclusiva', %s, id"
                     " from public.defect_families where org_id=%s and label='flaky'", (user, org))
    assert read_snapshot(**args) == baseline
    with psycopg.connect(DBURL) as conn:
        conn.execute("update public.qa_knowledge set domain='nuevo' where org_id=%s and kind='regla_negocio'", (org,))
        fam = conn.execute("select defect_family_id from public.qa_knowledge where org_id=%s"
                           " and project=%s and kind='leccion'", (org, PROJ)).fetchone()[0]
    idx, deposit = read_snapshot(**args)
    assert deposit != baseline[1] and idx["score"] != baseline[0]["score"]
    assert compute_deposit(**args) == deposit
    repo = AssuranceRepository(DBURL)
    repo.set_family_label(user_id=user, family_id=str(fam), label="infra", reason=None)
    idx, current = read_snapshot(**args)
    assert current != deposit and idx["inventario"]["etiquetas_con_razon"] == 0


def test_legacy_handover_keeps_original_digest(org_poblada):
    import hashlib
    from src.certify.signing import canonical_json
    from src.continuity.manifest import compute_deposit

    args = dict(user_id=org_poblada["user"], org_id=org_poblada["org"], project="sin-runs")
    # Reconstruir en forma independiente los seis campos del esquema histórico v2.
    with psycopg.connect(DBURL) as conn:
        rows = conn.execute("select id::text, kind, title, challenge, approach, outcome"
                            " from public.qa_knowledge where org_id=%s and project=%s order by id",
                            (args["org_id"], args["project"])).fetchall()
    lines = []
    for row in rows:
        item = dict(zip(("id", "tipo", "title", "challenge", "approach", "outcome"), row))
        lines.append(row[0] + ":" + hashlib.sha256(canonical_json(item)).hexdigest())
    expected = hashlib.sha256("\n".join(lines).encode()).hexdigest()
    assert len(lines) == 4
    assert compute_deposit(**args, legacy=True)["sha256"] == expected
    assert compute_deposit(**args)["sha256"] != expected
