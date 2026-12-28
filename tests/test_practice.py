from uuid import uuid4

import pytest
from pydantic import ValidationError

from src.continuity.brain_api import Practice
from src.onboarding.practice import itinerary


def card(key, kind="flujo", **values):
    return dict(dict(id=key, revision=1, title=key, project="A", status="activo", kind=kind,
                     domain="Pagos", tags=[]), **values)


def plan(items, results=(), history=(), track="general", domain=""):
    return itinerary(items, results, history, project="A", track=track, domain=domain, partial=False)


def test_track_scope_and_privacy():
    rows = [card("a"), card("b", "runbook"), card("c", "contacto"), card("d", "dato_prueba"),
            card("e", project="B", domain="Otra"), card("f", project=None, domain="General"),
            card("g", status="obsoleto"), card("h", domain="Stock")]
    route = plan(rows, track="functional", domain=" pagos ")
    assert route["domains"] == ["Pagos", "Stock"]
    assert route["total"] == 1 and route["steps"][0]["source"]["id"] == "a"
    tech = plan(rows, track="technical")
    assert tech["total"] == 1 and tech["steps"][0]["source"]["id"] == "b"
    assert tech["task_signature"] != route["task_signature"]
    assert plan(rows, domain="Otro")["steps"] == []


def test_progress_is_per_revision_without_feedback_or_notes():
    rows = [card("a"), card("b"), card("c")]
    route = plan(rows)
    history = [dict(task=step["task"], outcome=state, note="Privado")
               for step, state in zip(route["steps"], ["independent", "assisted", "blocked"])]
    updated = plan(rows, history=history)
    assert updated["counts"] == {"new": 0, "assisted": 1, "blocked": 1, "independent": 1}
    assert [s["state"] for s in updated["steps"]] == ["blocked", "assisted"]
    assert "Privado" not in repr(updated)
    rows[0]["revision"] += 1
    assert plan(rows, history=history)["counts"]["new"] == 1
    assert not plan([], history=history)["total"]


def test_incident_uses_real_failure_and_explicit_domain_only():
    rows = [card("a", tags=["test:charge"]), card("b", defect_family_id="f")]
    def result(name, run, status="fail", family_id=None):
        return dict(test_name=name, status=status, run_id=run, ran_at=run, family_id=family_id)
    results = [result("charge", "5", "pass"), result("charge", "4"), result("charge", "3"),
               result("foreign", "2"), result("refund", "1", family_id="f")]
    route = plan(rows, results, domain="Pagos")
    assert {s["task"]["run_id"] for s in route["steps"] if s["kind"] == "incident"} == {"4", "1"}
    assert "foreign" not in repr(route)
    assert plan([], results)["total"] == 3


def test_batches_prioritize_gaps_then_rotate_and_finish():
    rows = [card(str(i)) for i in range(8)]
    route = plan(rows)
    assert route["total"] == 8 and len(route["steps"]) == 5
    history = [dict(task=s["task"], outcome="independent") for s in route["steps"]]
    remaining = plan(rows, history=history)
    assert len(remaining["steps"]) == 3 and remaining["counts"]["independent"] == 5
    history += [dict(task=s["task"], outcome="independent") for s in remaining["steps"]]
    assert not plan(rows, history=history)["steps"]


def test_practice_command_requires_signature_and_rejects_injected_tasks_or_identity():
    valid = dict(action="practice", track="general", task_signature="0" * 64)
    assert Practice(**valid).domain == ""
    for extra in [dict(task_signature=None), dict(track="fake"), dict(tasks=[]), dict(user_id=str(uuid4()))]:
        with pytest.raises(ValidationError):
            Practice(**{**valid, **extra})
