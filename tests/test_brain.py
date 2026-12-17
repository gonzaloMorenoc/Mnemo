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
