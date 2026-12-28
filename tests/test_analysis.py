from datetime import datetime, timedelta, timezone

import pytest

from src.continuity.analysis import evidence, release

NOW = datetime.now(timezone.utc)
RUNS = [{"id": "new", "at": NOW}, {"id": "old", "at": NOW - timedelta(days=1)}]
ITEM = dict(id="1", kind="flujo", tags=["critico", "api:POST /pago", "test:pay"],
            changed_at=NOW - timedelta(hours=1))


def result(status, run="new", name="pay"):
    return dict(test_name=name, status=status, run_id=run)


def test_analysis_no_people_or_private_text():
    results = [result("pass"), dict(result("fail", "old", "related"), family_id="f")]
    items = [dict(ITEM, defect_family_id="f", approach="privado")]
    card, = evidence(items, results, None)
    assert card["independent"] is None and "privado" not in repr(card)
    assert card["operations"] == ["POST /pago"] and card["critical"]
    assert [t["name"] for t in card["tests"]] == ["pay", "related"]
    assert evidence(items, results, {"1": dict(independent=1, assessed=2)})[0]["independent"] == 1


@pytest.mark.parametrize("status,expected", [("pass", "clear"), ("fail", "stop"),
                                             ("flaky", "review"), ("skipped", "review")])
def test_candidate(status, expected):
    results = [result(status), result("pass", "old")]
    report = release(RUNS, results, evidence([ITEM], results, None), NOW, False)
    assert report["verdict"] == expected
    assert report["gaps"] == ([] if expected == "clear" else ["1"])
    if status == "fail":
        assert report["counts"] == {"regression": 1}


def test_missing_or_stale_evidence():
    assert release([], [], [], NOW, False) is None
    assert release(RUNS, [result("pass", "old")], [], NOW, False)["verdict"] == "unknown"
    rows = [result("pass"), result("fail", "old"), result("pass", "old", "legacy")]
    report = release(RUNS, rows, [], NOW, False)
    assert report["counts"] == {"recovered": 1, "missing": 1}
    assert report["verdict"] == "review"
    assert release(RUNS, rows[:2], [], NOW, True)["verdict"] == "review"
    assert release(RUNS, rows[:2], [], NOW + timedelta(days=100), False)["verdict"] == "review"
    cards = evidence([dict(ITEM, changed_at=NOW)], rows, {})
    assert release(RUNS, rows[:2], cards, NOW, False)["gaps"] == ["1"]
