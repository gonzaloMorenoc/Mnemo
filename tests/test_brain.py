from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from src.api_v2 import router
from src.continuity import drills
from src.continuity.brain import build_report
from src.continuity.brain_api import Answer
from src.security import AuthenticatedUser, get_current_user

NOW = datetime.now(timezone.utc)


def item(key="rule", **values):
    return {**dict(id=key, project="A", title="Reembolso", kind="regla_negocio",
                   tags=["test:pay"], status="activo", revision=2, changed_at=NOW,
                   created_at=NOW, updated_at=None, domain="pago", source="manual"), **values}


def report(rows, results=(), partial=False):
    return build_report(rows, results, project="A", now=NOW, partial=partial, supported={"rule"})


def test_empty_has_no_fake_tasks_or_perfect_inventory():
    r = report([item(project="B"), item(project=None), item(kind="contacto"),
                item(kind="dato_prueba"), item(status="obsoleto")])
    assert not r["tasks"] and not r["active"] and not r["sources"]
    assert {g["kind"] for g in r["gaps"]} == {"guide", "ci"}


@pytest.mark.parametrize("status,offset,expected", [
    ("pass", -1, "before"), ("flaky", 1, "pending"), ("fail", 1, "failure"), ("pass", 1, None),
])
def test_gap_requires_recent_evidence_and_respects_latest_run(status, offset, expected):
    result = dict(test_name="pay", run_id="new", ran_at=NOW + timedelta(days=offset), status=status)
    r = report([item(), item("guide", kind="runbook")], [result, {**result, "run_id": "old", "status": "fail"}])
    assert r["tests"] == {status: 1}
    assert [g["kind"] for g in r["gaps"]] == ([expected] if expected else [])
    assert r["tasks"][0]["run_id"] == "new"


def test_references_conflicts_limits_and_no_private_text_in_drills():
    rows = [item("a", approach="Límite 3 intentos"), item("b", approach="Límite 5 intentos")]
    r = report(rows + [item(str(i), tags=[]) for i in range(35)], partial=True)
    assert r["partial"] and r["gap_count"] > len(r["gaps"]) == 30
    assert {s["id"] for s in r["gaps"][0]["refs"]} == {"a", "b"}
    assert "intentos" not in repr(r["tasks"])


@pytest.mark.parametrize("state,count", [("independent", 1), ("assisted", 0), ("unknown", 1)])
def test_inconsistent_answers_rejected(state, count):
    with pytest.raises(ValidationError):
        Answer(outcome=state, note="motivo", minutes=5, interventions=count)


def test_api_refuses_forged_identity_and_honors_session(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(user_id="me", email="me@x.org", claims={})
    params = dict(org_id=str(uuid4()), project="A")
    client = TestClient(app)
    captured = {}
    monkeypatch.setattr(drills, "change", lambda **args: captured.update(args))
    assert client.post("/v2/brain/drills", params=params, json={"action": "start", "user_id": "admin"}).status_code == 422
    assert not captured
    assert client.post("/v2/brain/drills", params=params, json={"action": "start"}).status_code == 200
    assert captured["user_id"] == "me"
    monkeypatch.setattr(drills, "dashboard", lambda **args: (_ for _ in ()).throw(drills.Unavailable()))
    assert client.get("/v2/brain", params=params).status_code == 404


def test_a_pass_cannot_hide_missing_outdated_or_unstable_siblings():
    names = ["ok", "absent", "old", "skipped", "flaky", "red"]
    rows = [item(tags=["test:" + n for n in names]), item("guide", kind="runbook")]
    results = [dict(test_name=n, run_id=n, ran_at=NOW + timedelta(hours=offset), status=status)
               for n, offset, status in [("ok", 1, "pass"), ("red", 1, "fail"),
                                         ("flaky", 1, "flaky"), ("skipped", 1, "skipped"),
                                         ("old", -1, "fail")]]
    gaps = {g["kind"]: g for g in report(rows, results)["gaps"]}
    assert set(gaps) == {"missing", "before", "pending", "failure"}
    assert gaps["before"]["examples"] == ["old"]
    assert gaps["failure"]["run_id"] == "red"
    assert gaps["pending"]["examples"] == ["flaky", "skipped"]
    assert gaps["missing"]["examples"] == ["absent"]


def test_outdated_failure_cannot_be_attributed_to_new_version():
    result = dict(test_name="pay", run_id="last", ran_at=NOW, status="fail")
    r = report([item()], [result])
    assert [g["kind"] for g in r["gaps"]] == ["guide", "before"]
    assert r["tests"]["fail"] == 1


def test_draft_can_be_incomplete_but_cannot_be_submitted():
    from src.continuity.brain_api import Record

    fields = dict(drill_id=uuid4(), version=1, answers=[
        dict(outcome="assisted", note="Por revisar", minutes=0, interventions=0)
    ])
    assert Record(action="save", **fields).answers[0].note == "Por revisar"
    with pytest.raises(ValidationError):
        Record(action="submit", **fields)


def test_repeat_rejects_client_supplied_task_and_identity():
    from src.continuity.brain_api import Repeat

    fields = dict(action="repeat", drill_id=uuid4(), task_index=0, item_id=uuid4(), revision=2)
    assert Repeat(**fields).revision == 2
    for extra in (dict(participant=uuid4()), dict(tasks=[]), dict(answers=[]), dict(comparable=True)):
        with pytest.raises(ValidationError):
            Repeat(**fields, **extra)


def test_executive_report_checks_session_and_role(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(user_id="me", email="me@x.org", claims={})
    params = dict(org_id=str(uuid4()), project="A")
    client = TestClient(app)
    captured = {}

    def refuse(**kwargs):
        captured.update(kwargs)
        raise PermissionError

    monkeypatch.setattr(drills, "executive_report", refuse)
    assert client.get("/v2/brain/report", params={**params, "user_id": "forged"}).status_code == 403
    assert captured == dict(**params, user_id="me")


def test_portfolio_uses_session_and_checks_permission(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_current_user] = lambda: AuthenticatedUser(user_id="qa", email="me@x.org", claims={})
    client = TestClient(app)
    org_id = str(uuid4())
    captured = {}

    def refuse(**kwargs):
        captured.update(kwargs)
        raise PermissionError

    monkeypatch.setattr(drills, "portfolio", refuse)
    assert client.get("/v2/brain/portfolio", params={"org_id": org_id, "user_id": "owner"}).status_code == 403
    assert captured == {"org_id": org_id, "user_id": "qa"}


def test_health_uses_only_active_local_public_sources_and_anonymous_authorship():
    rows = [item("a", tags=["crítico"]), item("b", tags=[]),
            item("c", project="B", kind="runbook", approach="Privado"),
            item("d", kind="contacto", tags=["critico"]), item("e", status="obsoleto"),
            item("f", project=None, kind="runbook", approach="Compartido")]
    def health(authors):
        return build_report(rows, [], project="A", now=NOW, partial=False,
                            supported=set(), authors=authors)["health"]

    result = health({"a": "persona", "b": "persona"})
    assert result["counts"] == {"evidence": 2, "ownership": 1, "coverage": 1}
    assert result["critical"] == result["urgent"] == 1
    assert {r["id"] for f in result["items"] for r in f["refs"]} == {"a", "b"}
    assert "persona-secreta" not in repr(health({"a": "persona-secreta", "b": "persona-secreta"}))
    for authors in ({"a": "x"}, {"a": "x", "b": "y"}, {}):
        assert not health(authors)["counts"].get("ownership")
    rows.append(item("guide", kind="runbook", domain=" PAGO ", approach="Pasos para reembolsar"))
    assert not health({})["counts"].get("coverage")


def test_health_shows_both_quotes_and_counts_before_detail_limit():
    rows = [item("a", approach="Límite 3 intentos"), item("b", approach="Límite 5 intentos")]
    result = report(rows + [item(str(i), tags=[]) for i in range(50)], partial=True)["health"]
    assert result["partial"] and result["total"] == 53
    assert result["items"][0]["quotes"] == ["Límite 3 intentos", "Límite 5 intentos"]
    assert len(result["items"]) == 41 and result["counts"]["evidence"] == 52


def test_health_dates_and_failures_are_independent_of_document_age():
    old = NOW - timedelta(days=100)
    rule = item(changed_at=old, created_at=NOW - timedelta(days=90), tags=["test:pay", "test:refund"])
    result = dict(test_name="pay", run_id="r", ran_at=NOW - timedelta(days=90), status="pass")
    health = report([rule], [result])["health"]
    assert health["counts"] == {"age": 1, "evidence": 1}
    assert health["items"][0]["missing"] == 2
    assert health["items"][1]["days"] == 90
    recent = dict(result, ran_at=NOW - timedelta(days=1))
    failure = dict(recent, test_name="refund", status="fail", run_id="failed")
    health = report([rule], [recent, failure])["health"]
    assert health["urgent"] == 1
    assert health["items"][0]["run_id"] == "failed" and health["items"][0]["missing"] == 1
    assert report([rule], [recent, dict(failure, status="pass")])["health"]["counts"] == {"age": 1}
