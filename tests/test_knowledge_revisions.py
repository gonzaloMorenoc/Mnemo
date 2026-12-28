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
    yield from _organization()


@pytest.fixture
def other_org():
    yield from _organization()


def _organization():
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
    assert report["impact"]["paths"] == [dict(path="src/pay.ts", state="executed", tests=["card"],
                                              linked=1, executed=1)]
    assert "pay_foreign" not in repr(report)
    row, = report["recommendations"]
    assert row["name"] == "card" and row["status"] == "fail"
    assert row["sources"][0]["matches"] == ["src/pay.ts"] and row["weights"]["file"]


def test_project_drill_review_and_blocker_lifecycle(org):
    from src.continuity.analysis import analysis
    from src.continuity.drills import dashboard, change, Conflict
    from src.continuity.brain_api import Start, Review, Record, Resolve, Revert

    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = [1.0] + [0.0] * 383
    other_id = str(uuid.uuid4())
    owner = dict(**org, project="A")
    qa = dict(owner, user_id=other_id)
    other = repo.create_item(**org, kind="runbook", title="Ajeno", project="B")
    guide = repo.create_item(**org, kind="runbook", title="Entorno", project="A")
    repo.create_item(**org, kind="riesgo", title="Cobros", project="A")
    repo.create_item(**org, kind="contacto", title="Privado", project="A")
    with psycopg.connect(DBURL) as conn:
        conn.execute("insert into auth.users(id,email,role,aud,created_at,updated_at)"
                     " values (%s,%s,'authenticated','authenticated',now(),now())",
                     (other_id, f"qa-{other_id}@test.internal"))
    try:
        with pytest.raises(LookupError):
            dashboard(**qa)
        with psycopg.connect(DBURL) as conn:
            conn.execute("insert into public.memberships(org_id,user_id,role) values (%s,%s,'viewer')",
                         (org["org_id"], other_id))
        start = Start(action="start")
        with pytest.raises(PermissionError):
            change(**qa, command=start)
        with psycopg.connect(DBURL) as conn:
            conn.execute("update public.memberships set role='member' where user_id=%s and org_id=%s",
                         (other_id, org["org_id"]))
        with pytest.raises(Conflict):
            change(**qa, command=Start(action="start", task_signature="0" * 64))
        change(**qa, command=Start(action="start", task_signature=dashboard(**qa)["task_signature"]))
        with pytest.raises(Conflict):
            change(**qa, command=start)
        report = dashboard(**qa)
        assert "Ajeno" not in repr(report) and "Privado" not in repr(report)
        assert dashboard(**owner)["drills"] == []
        d, = report["drills"]
        key = dict(drill_id=d["id"], version=d["version"])
        with pytest.raises(LookupError):
            change(**dict(qa, project="B"), command=Revert(action="discard", **key))
        answer = dict(outcome="independent", note="Entorno listo", minutes=3, interventions=0)
        with pytest.raises(Conflict):
            change(**qa, command=Record(**key, action="submit", answers=[answer, None]))
        save = Record(**key, action="save", answers=[answer, None])
        receipt = change(**qa, command=save)
        assert receipt["version"] == 2 and receipt["draft_saved_at"].tzinfo
        with pytest.raises(Conflict):
            change(**qa, command=Record(**key, action="save", answers=[dict(answer, note="Otra pestaña"), None]))
        restored, = dashboard(**qa)["drills"]
        assert restored["answers"] == [answer, None]
        assert restored["draft_saved_at"] == receipt["draft_saved_at"]
        assert dashboard(**owner)["drills"] == []
        answers = [answer, dict(answer, outcome="blocked", note="Falta la regla", interventions=2)]
        change(**qa, command=Record(drill_id=d["id"], version=2, action="submit", answers=answers))
        assert not dashboard(**owner)["blockers"]
        assert dashboard(**owner)["pending_count"] == 1
        assert dashboard(**qa)["pending_count"] == 0
        assert dashboard(**qa)["reviewer_available"] and not dashboard(**owner)["reviewer_available"]
        review = dict(drill_id=d["id"], version=3, feedback="Falta una referencia")
        with pytest.raises(PermissionError):
            change(**qa, command=Review(**review, action="validate"))
        change(**owner, command=Review(**review, action="return"))
        assert dashboard(**qa)["drills"][0]["feedback"] == review["feedback"]
        change(**qa, command=Record(drill_id=d["id"], version=4, action="submit", answers=answers))
        change(**owner, command=Review(drill_id=d["id"], version=5, action="validate", feedback="Verificado"))
        report = dashboard(**owner)
        assert report["drills"][0]["metrics"] == dict(independent=1, total=2, blocked=1,
                                                       autonomy=50, minutes=6, interventions=2)
        assert report["blocker_count"] == 1
        evidence = analysis(**owner)
        assert "Entorno listo" not in repr(evidence) and other_id not in repr(evidence)
        assert {c["title"]: c["independent"] for c in evidence["cards"]} == {"Entorno": 1, "Cobros": 0}
        assert all(c["assessed"] is None for c in analysis(**qa)["cards"])
        closure = dict(action="resolve", drill_id=d["id"], task_index=1, revision=1)
        with pytest.raises(Conflict):
            change(**owner, command=Resolve(**closure, item_id=other["id"]))
        fix = Resolve(**closure, item_id=guide["id"])
        with pytest.raises(PermissionError):
            change(**qa, command=fix)
        change(**owner, command=fix)
        assert not dashboard(**owner)["blockers"]
        repo.update_item(**org, item_id=guide["id"], fields={"approach": "Cambió la solución"})
        revised = analysis(**owner)
        assert next(c for c in revised["cards"] if c["title"] == "Entorno")["assessed"] == 0
        assert revised["events"][0]["fields"] == ["approach"]
        assert dashboard(**owner)["blocker_count"] == 1
        with pytest.raises(Conflict):
            change(**owner, command=fix)
        change(**owner, command=Resolve(**dict(closure, revision=2), item_id=guide["id"]))
        assert not dashboard(**owner)["blockers"]
        repo.delete_item(**org, item_id=guide["id"])
        assert dashboard(**owner)["blocker_count"] == 1
        change(**owner, command=start)
        own = next(x for x in dashboard(**owner)["drills"] if x["mine"])
        change(**owner, command=Record(drill_id=own["id"], version=1, action="submit", answers=[answer]))
        with pytest.raises(PermissionError):
            change(**owner, command=Review(drill_id=own["id"], version=2, action="validate", feedback="ok"))
        change(**owner, command=Revert(drill_id=own["id"], version=2, action="withdraw"))
        change(**owner, command=Revert(drill_id=own["id"], version=3, action="discard"))
        assert len(dashboard(**owner)["drills"]) == 1
    finally:
        with psycopg.connect(DBURL) as conn:
            conn.execute("delete from auth.users where id=%s", (other_id,))


@pytest.mark.parametrize("outcome", ["independent", "assisted", "blocked"])
def test_drill_repeat_evidence(org, outcome):
    from src.continuity.drills import dashboard, change, Conflict
    from src.continuity.brain_api import Start, Review, Record, Resolve, Repeat
    from src.continuity.drills import executive_report, portfolio

    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = [1.0] + [0.0] * 383
    source = repo.create_item(**org, kind="runbook", title="Preparar cobros", project="A")
    second = str(uuid.uuid4())
    reviewer = str(uuid.uuid4())
    first = dict(**org, project="A")
    qa = dict(first, user_id=second)
    admin = dict(first, user_id=reviewer)
    with psycopg.connect(DBURL) as conn:
        for actor, role in [(second, "member"), (reviewer, "admin")]:
            conn.execute("insert into auth.users(id,email,role,aud,created_at,updated_at)"
                         " values (%s,%s,'authenticated','authenticated',now(),now())",
                         (actor, f"qa-{actor}@test.internal"))
            conn.execute("insert into public.memberships(org_id,user_id,role) values (%s,%s,%s)",
                         (org["org_id"], actor, role))
    try:
        def submit(actor, answer):
            drill = next(d for d in dashboard(**actor)["drills"] if d["mine"] and d["state"] == "draft")
            assert not drill["answers"]
            change(**actor, command=Record(drill_id=drill["id"], version=1, action="submit", answers=[answer]))
            return Review(action="validate", drill_id=drill["id"], version=2, feedback="Comprobado")

        change(**first, command=Start(action="start"))
        assert executive_report(**admin)["total"] == 0
        with pytest.raises(PermissionError):
            executive_report(**qa)
        original = dict(outcome="blocked", minutes=17, interventions=2, note="Notas del primer QA")
        review = submit(first, original)
        change(**admin, command=review)
        key = dict(drill_id=review.drill_id, task_index=0, item_id=source["id"], revision=1)
        repeat = Repeat(action="repeat", **key)
        assert executive_report(**first)["unresolved"] == 1
        with pytest.raises(Conflict):
            change(**qa, command=repeat)
        change(**admin, command=Resolve(action="resolve", **key))
        assert not dashboard(**first)["recovery"]["compared"]
        assert executive_report(**admin)["ready"] == 1
        project, = portfolio(org_id=org["org_id"], user_id=reviewer)["projects"]
        assert project["blockers"] == 0 and project["ready"] == project["evidence"] == 1
        options = dashboard(**qa)["repeat_options"]
        assert len(options) == 1 and "note" not in repr(options)
        with pytest.raises(PermissionError):
            change(**first, command=repeat)
        change(**qa, command=repeat)
        assert "Notas del primer QA" not in repr(dashboard(**qa))
        assert dashboard(**admin)["recovery"]["items"][0]["status"] == "pending"
        assert executive_report(**admin)["pending"] == 1
        assert portfolio(**org)["projects"][0]["pending"] == 1
        with pytest.raises(Conflict):
            change(**qa, command=repeat)
        answer = dict(outcome=outcome, minutes=5, interventions=int(outcome != "independent"), note="Prueba")
        if outcome == "independent":
            repo.update_item(**org, item_id=source["id"], fields={"approach": "Cambió la guía"})
            change(**admin, command=submit(qa, answer))
            report = dashboard(**admin)["recovery"]
            assert report["changed"] == 1 and report["compared"] == 0
            assert executive_report(**admin)["changed"] == 1
            assert portfolio(**org)["projects"][0]["changed"] == 1
            key["revision"] = 2
            change(**admin, command=Resolve(action="resolve", **key))
            with pytest.raises(Conflict):
                change(**qa, command=repeat)
            repeat = Repeat(action="repeat", **key)
            change(**qa, command=repeat)
        check = submit(qa, answer)
        if outcome == "independent":
            change(**admin, command=check.model_copy(update={"action": "return"}))
            # Una fecha anterior no debe ocultar la repetición devuelta.
            with psycopg.connect(DBURL) as conn:
                conn.execute("update public.handover_drills set reviewed_at=now()-interval '1 day' where id=%s",
                             (check.drill_id,))
            assert executive_report(**admin)["pending"] == 1
            assert dashboard(**admin)["recovery"]["items"][0]["status"] == "pending"
            change(**qa, command=Record(action="submit", drill_id=check.drill_id, version=3, answers=[answer]))
            check = check.model_copy(update={"version": 4})
        assert dashboard(**first)["pending_count"] == 0
        with pytest.raises(PermissionError):
            change(**first, command=check)
        change(**admin, command=check)
        report = dashboard(**admin)["recovery"]
        assert report["total"] == report["compared"] == 1
        assert report["recovered"] == int(outcome == "independent")
        summary = executive_report(**admin)
        assert summary["total"] == summary["compared"] == 1
        project, = portfolio(**org)["projects"]
        assert project["evidence"] == 0 and project["last_review"]
        assert project["blockers"] == project["repeated"] == int(outcome == "blocked")
        assert summary["recovered"] == int(outcome == "independent")
        assert summary["assisted"] == int(outcome == "assisted")
        assert summary["blocked"] == summary["open_blockers"] == int(outcome == "blocked")
        assert (summary["before_minutes"], summary["after_minutes"]) == (17, 5)
        assert (summary["before_help"], summary["after_help"]) == (2, answer["interventions"])
        assert "Notas del primer QA" not in repr(summary) and second not in repr(summary)
        pair, = report["items"]
        assert pair["original"]["minutes"] == 17 and pair["result"]["minutes"] == 5
        assert pair["current"] and pair["solution"]["revision"] == key["revision"]
        assert "note" not in pair["original"] and "note" not in pair["result"]
        with pytest.raises(Conflict):
            change(**qa, command=repeat)
        repo.delete_item(**org, item_id=source["id"])
        report = dashboard(**admin)["recovery"]
        assert not report["items"][0]["current"] and report["compared"] == 1
        assert executive_report(**admin)["outdated"] == 1
    finally:
        with psycopg.connect(DBURL) as conn:
            conn.execute("delete from auth.users where id in (%s,%s)", (second, reviewer))


def test_report_counts_all_original_blockers_and_scopes_project(org):
    from src.continuity.drills import dashboard, executive_report
    from psycopg.types.json import Jsonb

    with psycopg.connect(DBURL) as conn:
        for project, count in (("A", 23), ("B", 2)):
            conn.execute("insert into public.projects(org_id,key,name) values (%s,%s,%s)",
                         (org["org_id"], project, project))
            conn.execute("""
                with inserted as (
                    insert into public.handover_drills
                       (org_id,project,participant,state,tasks,answers,submitted_at,reviewed_at)
                    select %s,%s,%s,'validated',%s,%s,now(),now() from generate_series(1,%s)
                    returning id
                )
                insert into public.handover_blockers(drill_id,task_index) select id,0 from inserted
            """, (org["org_id"], project, org["user_id"], Jsonb([{"prompt": "Ejercicio"}]),
                  Jsonb([dict(outcome="blocked", minutes=3, interventions=1, note="Privado")]), count))
    assert len(dashboard(**org, project="A")["recovery"]["items"]) == 20
    summary = executive_report(**org, project="A")
    assert summary["total"] == summary["open_blockers"] == summary["unresolved"] == 23
    assert summary["before_minutes"] is None and summary["after_minutes"] is None
    assert executive_report(**org, project="B")["total"] == 2
    assert "Privado" not in repr(summary)


def test_homonymous_projects_are_isolated(org, other_org):
    from src.continuity import drills
    from src.continuity.brain_api import Start, Revert
    from src.graph.service import GraphService

    vector = [1.0] + [0.0] * 383
    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = vector
    graph = GraphService()
    for tenant, title in [(org, "Guía Norte"), (other_org, "Guía Sur")]:
        repo.create_item(**tenant, kind="runbook", title=title, project="pagos")
        drills.change(**tenant, project="pagos", command=Start(action="start"))

    outsider = dict(org, org_id=other_org["org_id"])
    assert not repo.search_semantic(**outsider, query_embedding=vector, project="pagos")
    assert not graph.build_graph(**outsider)["nodes"]
    with pytest.raises(PermissionError):
        drills.portfolio(**outsider)
    from src.continuity.analysis import analysis
    for read in (drills.dashboard, drills.executive_report, analysis):
        with pytest.raises(drills.Unavailable):
            read(**outsider, project="pagos")

    # Una misma cuenta pertenece a ambos clientes, con distintos permisos.
    with psycopg.connect(DBURL) as conn:
        conn.execute("insert into public.memberships(org_id,user_id,role) values (%s,%s,'member')",
                     (other_org["org_id"], org["user_id"]))
    for tenant, title in [(org, "Guía Norte"), (outsider, "Guía Sur")]:
        hits = repo.search_semantic(**tenant, query_embedding=vector, project="pagos")
        assert [hit["title"] for hit in hits] == [title]
        nodes = graph.build_graph(**tenant)["nodes"]
        assert [n["label"] for n in nodes if n["type"] == "knowledge"] == [title]
        assert [s["title"] for s in drills.dashboard(**tenant, project="pagos")["sources"]] == [title]

        report = analysis(**tenant, project="pagos")
        assert [c["title"] for c in report["cards"]] == [title]
        assert report["events"][0]["id"] == report["cards"][0]["id"]
        assert report["team"] == (tenant == org)
        assert report["cards"][0]["independent"] == (0 if tenant == org else None)
    with pytest.raises(PermissionError):
        drills.portfolio(**outsider)
    north = drills.dashboard(**org, project="pagos")["drills"][0]
    assert not drills.dashboard(**outsider, project="pagos")["drills"]
    with pytest.raises(drills.Unavailable):
        drills.change(**outsider, project="pagos", command=Revert(
            action="discard", drill_id=north["id"], version=north["version"]))
    with pytest.raises(PermissionError):
        drills.executive_report(**outsider, project="pagos")
    assert drills.executive_report(**org, project="pagos")["project_id"] != (
        drills.executive_report(**other_org, project="pagos")["project_id"])


def test_portfolio_scopes_projects_and_distinguishes_no_history(org, other_org):
    from src.continuity.drills import portfolio

    with psycopg.connect(DBURL) as conn:
        for actor, key in [(org, "pagos"), (org, "nuevo"), (org, "archivo"), (other_org, "pagos")]:
            conn.execute("insert into public.projects(org_id,key,name,archived_at) values (%s,%s,%s,%s)",
                         (actor["org_id"], key, key, "2026-01-01" if key == "archivo" else None))
        conn.execute("""
            insert into public.handover_drills(org_id,project,participant,state,tasks,answers,submitted_at,reviewed_at)
            values (%s,'pagos',%s,'validated','[{"prompt":"Prueba"}]',
                    '[{"outcome":"independent","note":"Reservado","minutes":3,"interventions":0}]', now(),now())
        """, (org["org_id"], org["user_id"]))
    rows = {r["key"]: r for r in portfolio(**org)["projects"]}
    assert set(rows) == {"pagos", "nuevo"}
    assert rows["pagos"]["blockers"] == 0 and rows["pagos"]["last_review"]
    assert rows["pagos"]["evidence"] is None
    assert rows["nuevo"]["blockers"] is None and rows["nuevo"]["last_review"] is None
    other, = portfolio(**other_org)["projects"]
    assert other["blockers"] is None and other["id"] != rows["pagos"]["id"]
    assert "Reservado" not in repr(rows)


def test_health_distinguishes_recorded_authors_in_same_project(org, other_org):
    from src.continuity.drills import dashboard

    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = [1.0] + [0.0] * 383
    args = dict(kind="riesgo", domain="pagos", project="A", tags=["critico"])
    first = repo.create_item(**org, title="Cobro", **args)
    repo.create_item(**org, title="Devolución", **args)
    repo.create_item(**other_org, title="Otro cliente", **args)
    health = dashboard(**org, project="A")["health"]
    assert health["counts"]["ownership"] == 1 and health["critical"] == 2
    assert "Otro cliente" not in repr(health) and org["user_id"] not in repr(health)
    with psycopg.connect(DBURL) as conn:
        conn.execute("insert into public.memberships(org_id,user_id,role) values (%s,%s,'admin')",
                     (org["org_id"], other_org["user_id"]))
    repo.update_item(org_id=org["org_id"], user_id=other_org["user_id"],
                     item_id=first["id"], fields={"approach": "Comprobar el primer cobro"})
    assert not dashboard(**org, project="A")["health"]["counts"].get("ownership")


def test_personal_practice_uses_current_version_and_only_own_validations(org, other_org):
    from src.continuity.drills import learning, change, dashboard, Conflict, Unavailable
    from src.continuity.brain_api import Practice, Record, Review

    repo = QaKnowledgeRepository(DBURL, Mock())
    repo.embedder.embed.return_value = [1.0] + [0.0] * 383
    source = repo.create_item(**org, kind="flujo", title="Cobros", project="A", domain="Pagos")
    repo.create_item(**other_org, kind="flujo", title="Ajeno", project="A", domain="Pagos")
    owner = dict(**org, project="A")
    qa = dict(owner, user_id=other_org["user_id"])
    selection = dict(track="functional", domain="Pagos")
    with pytest.raises(Unavailable):
        learning(**qa, **selection)
    with psycopg.connect(DBURL) as conn:
        conn.execute("insert into public.memberships(org_id,user_id,role) values (%s,%s,'member')",
                     (org["org_id"], qa["user_id"]))
    route = learning(**qa, **selection)
    assert route["total"] == 1 and "Ajeno" not in repr(route)
    practice = Practice(action="practice", **selection, task_signature=route["task_signature"])
    change(**qa, command=practice)
    assert learning(**qa, **selection)["current"] == "draft"
    with pytest.raises(Conflict):
        change(**qa, command=practice)
    attempt, = dashboard(**qa)["drills"]
    assert attempt["tasks"] == [route["steps"][0]["task"]]
    answer = dict(outcome="independent", note="Nota privada", minutes=3, interventions=0)
    change(**qa, command=Record(action="submit", drill_id=attempt["id"], version=1, answers=[answer]))
    pending = learning(**qa, **selection)
    assert pending["current"] == "submitted" and pending["counts"]["independent"] == 0
    change(**owner, command=Review(action="validate", drill_id=attempt["id"], version=2, feedback="Correcto"))
    done = learning(**qa, **selection)
    assert done["counts"]["independent"] == 1 and not done["steps"]
    assert "Nota privada" not in repr(done)
    assert learning(**owner, **selection)["counts"]["new"] == 1
    repo.update_item(**org, item_id=source["id"], fields={"approach": "Cambió la regla"})
    with pytest.raises(Conflict):
        change(**qa, command=practice)
    assert learning(**qa, **selection)["counts"]["new"] == 1
