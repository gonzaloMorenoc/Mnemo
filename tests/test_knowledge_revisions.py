import os
import uuid

import psycopg
import pytest
from dotenv import load_dotenv

pytestmark = pytest.mark.integration
load_dotenv()

from unittest.mock import Mock
from src.knowledge.repository import QaKnowledgeRepository, RevisionConflict
from src.knowledge.proposal_repository import KnowledgeProposalRepository

DBURL = os.getenv("DATABASE_URL", "")


@pytest.fixture
def org():
    if not DBURL:
        pytest.skip("DATABASE_URL not configured")
    user_id = str(uuid.uuid4())
    with psycopg.connect(DBURL) as conn:
        with conn.cursor() as cur:
            cur.execute("insert into auth.users (id, email, role, aud, created_at, updated_at)"
                        " values (%s, %s, 'authenticated', 'authenticated', now(), now())",
                        (user_id, f"dedup-{user_id[:8]}@test.internal"))
            cur.execute("insert into public.organizations (name, created_by) values (%s,%s) returning id",
                        ("dedup-org-" + user_id[:8], user_id))
            org_id = str(cur.fetchone()[0])
        conn.commit()
    yield {"user_id": user_id, "org_id": org_id}
    with psycopg.connect(DBURL) as conn:
        with conn.cursor() as cur:
            cur.execute("delete from public.organizations where id=%s", (org_id,))
            cur.execute("delete from auth.users where id=%s", (user_id,))
        conn.commit()


def test_auto_proposal_follows_run_project_through_approval(org):
    embedder = Mock()
    embedder.embed.return_value = [1.0] + [0.0] * 383
    repo = KnowledgeProposalRepository(DBURL, embedder)
    with psycopg.connect(DBURL) as conn:
        fid = conn.execute("insert into public.defect_families(scope, org_id, signature, title)"
                           " values ('org', %s, 'sig', 'Error') returning id", (org["org_id"],)).fetchone()[0]
        runs = [conn.execute("insert into public.test_runs(org_id, project, source)"
                             " values (%s,%s,'playwright') returning id",
                             (org["org_id"], project)).fetchone()[0] for project in ("A", "B")]
    fields = dict(kind="leccion", title="Timeout", challenge=None, approach=None,
                  domain=None, outcome=None, tags=[])
    for run, project in zip(runs, ("A", "B")):
        row = repo.upsert_proposal(**org, defect_family_id=str(fid), run_id=str(run),
                                   created_by=org["user_id"], **fields)
        key = dict(user_id=org["user_id"], proposal_id=row["id"])
        assert row["project"] == project
        assert repo.get_proposal(**key)["project"] == project
        assert [p["project"] for p in repo.list_proposals(**org)] == [project]
    item = repo.approve(**key, **fields)
    with psycopg.connect(DBURL) as conn:
        assert conn.execute("select project from public.qa_knowledge where id=%s",
                            (item["id"],)).fetchone()[0] == "B"


def test_edit_history_conflicts_and_erasure(org):
    embedder = Mock()
    embedder.embed.return_value = [1.0] + [0.0] * 383
    repo = QaKnowledgeRepository(DBURL, embedder)
    item = repo.create_item(**org, kind="leccion", title="T", challenge="old", project="A")
    key = dict(**org, item_id=item["id"])
    other = {**key, "user_id": str(uuid.uuid4())}
    assert repo.revisions(**other) == []
    assert repo.update_item(**other, fields={"title": "X"}) is None
    fields = {"challenge": None, "expected_revision": 1}
    updated = repo.update_item(**key, fields=fields)
    assert updated["revision"] == 2 and updated["challenge"] is None
    with pytest.raises(RevisionConflict):
        repo.update_item(**key, fields=fields)
    latest, first = repo.revisions(**key)
    assert first["content"]["challenge"] == "old"
    assert "embedding" not in latest["content"]
    assert str(latest["actor_id"]) == org["user_id"]
    assert repo.delete_item(**key)
    with psycopg.connect(DBURL) as conn:
        assert not conn.execute("select 1 from public.knowledge_revisions where knowledge_id=%s",
                                (item["id"],)).fetchall()


def test_import_identity_includes_project(org):
    repo = KnowledgeProposalRepository(DBURL, Mock())
    args = dict(**org, created_by=org["user_id"], source="jira", external_ref="jira:X-1",
                external_url="https://example.org", kind="leccion", title="T", challenge=None,
                approach=None, domain=None, outcome=None, tags=[])
    for project in ("A", "B", None):
        assert repo.upsert_import_proposal(**args, project=project)["created"]
        assert not repo.upsert_import_proposal(**args, project=project)["created"]
    ref = dict(**org, external_ref="jira:X-1")
    assert repo.delete_pending_by_ref(**ref, project="A")
    assert repo.page_ref_status(**ref, project="B") == "pending"
    assert repo.page_ref_status(**ref) == "pending"


def test_project_risk_cannot_be_covered_by_another_client(org):
    from src.graph.gaps import _SQL_RIESGO_SIN_MITIGACION
    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = [1.0] + [0.0] * 383
    risk = repo.create_item(**org, kind="riesgo", title="R", domain="pago", project="A")
    repo.create_item(**org, kind="leccion", title="L", domain="pago", project="B")
    with psycopg.connect(DBURL) as conn:
        rows = conn.execute(_SQL_RIESGO_SIN_MITIGACION, (org["org_id"], org["org_id"])).fetchall()
        assert [row[0] for row in rows] == [risk["id"]]


def test_diagnostics_preserve_explicit_status(org, monkeypatch):
    from src.knowledge import insights

    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = [1.0] + [0.0] * 383
    source = repo.create_item(**org, kind="decision", title="Pagos", project="A",
                              tags=["test:checkout", "test:legacy", "test:duplicate"])
    repo.update_item(**org, item_id=source["id"], fields={"approach": "Nuevo flujo"})
    with psycopg.connect(DBURL) as conn:
        run = conn.execute("insert into public.test_runs(org_id,project,source)"
                           " values (%s,'A','junit') returning id", (org["org_id"],)).fetchone()[0]
        fid = conn.execute("insert into public.defect_families(scope,org_id,signature,title)"
                           " values ('org',%s,'sig','Error') returning id", (org["org_id"],)).fetchone()[0]
        for name, status in [("checkout", "flaky"), ("duplicate", "flaky"), ("duplicate", "fail")]:
            conn.execute("insert into public.test_results(run_id,org_id,test_name,status)"
                         " values (%s,%s,%s,%s)", (run, org["org_id"], name, status))
        for name in ("checkout", "legacy"):
            conn.execute("insert into public.failures(run_id,org_id,test_name,fingerprint,file,message,defect_family_id)"
                         " values (%s,%s,%s,%s,%s,'Timeout',%s)",
                         (run, org["org_id"], name, name, name + ".py", fid))
    monkeypatch.setattr(insights, "MAX_RESULTS", 3)
    report = repo.insights(**org, project="A", days=90)
    impact, = report["impacts"]
    assert {t["name"]: t["state"] for t in impact["tests"]} == {
        "checkout": "flaky", "legacy": "fail", "duplicate": "fail",
    }
    assert not report["partial"]

    repo.create_item(**org, kind="riesgo", title="Factura", project="A",
                     defect_family_id=str(fid), tags=["path:checkout.py"])
    regression = repo.regression(**org, project="A", story="", changes="checkout.py", limit=10)
    checkout = next(r for r in regression["recommendations"] if r["name"] == "checkout")
    assert checkout["runs"] == 1 and checkout["failures"] == 0
    assert checkout["status"] == "flaky" and checkout["weights"]["latest"] == 8
    assert checkout["weights"]["file"] and checkout["sources"][0]["via"] == "family"
    assert not regression["partial"]


def test_project_insights_scope_evidence_and_detect_post_change_failure(org):
    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = [1.0] + [0.0] * 383
    source = repo.create_item(**org, kind="decision", title="Límite", project="A",
                              domain="pago", approach="Máximo 3 intentos", tags=["test:login"])
    repo.create_item(**org, kind="riesgo", title="Bloqueo", domain="pago", approach="Máximo 3 intentos")
    repo.create_item(**org, kind="riesgo", title="Ajeno", project="B", domain="pago")
    repo.update_item(**org, item_id=source["id"], fields={"approach": "Máximo 5 intentos"})
    for project, status in [("A", "fail"), ("B", "pass")]:
        with psycopg.connect(DBURL) as conn:
            run = conn.execute("insert into public.test_runs(org_id,project,source)"
                               " values (%s,%s,'junit') returning id", (org["org_id"], project)).fetchone()[0]
            conn.execute("insert into public.test_results(run_id,org_id,test_name,status)"
                         " values (%s,%s,'login',%s)", (run, org["org_id"], status))
    args = dict(**org, project="A", days=90)
    assert repo.insights(**{**args, "user_id": str(uuid.uuid4())}) is None
    report = repo.insights(**args)
    assert report["analyzed"] == 2 and len(report["conflicts"]) == 1
    impact, = report["impacts"]
    assert impact["fields"] == ["approach"]
    assert impact["risk_count"] == 1 and impact["tests"][0]["state"] == "fail"


def test_regression_isolates_project_history_and_returns_only_real_evidence(org):
    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = [1.0] + [0.0] * 383
    repo.create_item(**org, kind="riesgo", title="Pago", project="A",
                     tags=["path:src/pay.ts", "test:card"])
    with psycopg.connect(DBURL) as conn:
        for project, name in [("A", "card"), ("B", "pay_foreign")]:
            run = conn.execute("insert into public.test_runs(org_id,project,source)"
                               " values (%s,%s,'junit') returning id", (org["org_id"], project)).fetchone()[0]
            conn.execute("insert into public.failures(run_id,org_id,test_name,fingerprint,file,message)"
                         " values (%s,%s,%s,'f','src/pay.ts','failed')", (run, org["org_id"], name))
    args = dict(**org, project="A", story="", changes="src/pay.ts", limit=10)
    assert repo.regression(**{**args, "user_id": str(uuid.uuid4())}) is None
    report = repo.regression(**args)
    assert report["observed"] == report["matched"] == 1
    row, = report["recommendations"]
    assert row["name"] == "card" and row["status"] == "fail"
    assert row["sources"][0]["matches"] == ["src/pay.ts"] and row["weights"]["file"]
