from datetime import datetime, timedelta, timezone

import pytest

from src.knowledge.insights import analyze

NOW = datetime(2026, 12, 16, tzinfo=timezone.utc)


def item(key, **kwargs):
    return {**dict(id=key, title="Pagos", kind="regla_negocio", project="A", domain="pago",
                   status="activo", created_at=NOW, updated_at=None, revision=1, tags=[]), **kwargs}


def report(*items, results=()):
    return analyze(items, results, project="A", days=90, now=NOW)


@pytest.mark.parametrize("a,b", [
    ("Se permite pagar", "No se permite pagar"),
    ("OTP obligatorio", "OTP opcional"),
    ("Caduca en 10 minutos.", "Caduca en 5 minutos."),
])
def test_conflicting_statements_show_evidence(a, b):
    left = item("a", approach=a, project=None)
    right = item("b", outcome=b)
    pair, = report(left, right)["conflicts"]
    assert (pair["left_quote"], pair["right_quote"]) == (a.rstrip("."), b.rstrip("."))
    for override in [dict(domain="otro"), dict(project="B"), dict(status="obsoleto"),
                     dict(kind="contacto"), dict(kind="dato_prueba"), dict(outcome=a)]:
        assert not report(left, {**right, **override})["conflicts"]


def test_stale_boundary_and_recent_edit():
    old = NOW - timedelta(days=90)
    result = report(item("new", created_at=old, updated_at=NOW),
                    item("old", created_at=old), item("x", created_at=old, status="obsoleto"))
    assert [r["id"] for r in result["stale"]] == ["old"]


def test_impact_uses_old_and_new_domains_and_observed_runs():
    old = item("a", tags=["test:old"], domain="envio")
    changed = {**old, "previous": old, "domain": "pago", "revision": 2, "changed_at": NOW,
               "tags": ["test:missing", "test:skipped"], "defect_family_id": "f"}
    results = [dict(test_name=name, status=status, family_id=fid, run_id="r",
                    ran_at=NOW + timedelta(days=offset))
               for name, status, fid, offset in [("pay", "pass", None, 2), ("skipped", "pass", None, 1),
                                                ("skipped", "skipped", None, 1),
                                                ("pay", "fail", "f", -1), ("old", "pass", None, -1)]]
    change, = report(changed, item("a1", kind="riesgo"), item("a2", kind="riesgo", domain="envio"),
                     item("b", kind="riesgo", project="B"), results=results)["impacts"]
    assert change["risk_count"] == 2 and change["passing"] == 1
    assert {t["name"]: t["state"] for t in change["tests"]} == {
        "pay": "pass", "old": "before", "missing": "unknown", "skipped": "skipped"}
    assert not report({**changed, "previous": {**old, "project": "B"}})["impacts"]


def test_truncated_does_not_claim_complete():
    report_data = report(*(item(str(i), created_at=NOW - timedelta(days=100)) for i in range(60)))
    assert report_data["partial"] and len(report_data["stale"]) == 50
