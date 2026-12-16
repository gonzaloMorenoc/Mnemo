from src.certify.certificate import build_certificate, compute_verdict

_COMPLETE = {"total": 10, "passed": 10, "failed": 0, "skipped": 0, "complete": True}


def test_run_verde_sin_manifiesto_es_sin_confirmar():
    assert compute_verdict([], confidence="high", manifest=None) == "sin_confirmar"


def test_run_verde_con_manifiesto_incompleto_es_sin_confirmar():
    assert compute_verdict([], confidence="high",
                           manifest={"total": 0, "complete": False}) == "sin_confirmar"


def test_run_verde_con_manifiesto_completo_es_apto():
    assert compute_verdict([], confidence="high", manifest=_COMPLETE) == "apto"


def test_run_con_fallos_reales_sigue_no_apto_aunque_falte_manifiesto():
    verdicts = [{"category": "real", "rule_applied": "R5_real_novel", "requires_approval": False}]
    assert compute_verdict(verdicts, confidence="high", manifest=None) == "no-apto"


def test_run_con_mantenimiento_sigue_reservas_sin_manifiesto():
    verdicts = [{"category": "maintenance", "rule_applied": "R3", "requires_approval": False}]
    assert compute_verdict(verdicts, confidence="high", manifest=None) == "apto-con-reservas"


def test_acta_v3_incluye_execution_manifest():
    cert = build_certificate(
        run={"org_id": "o", "project": "p", "commit_sha": "c", "run_id": "r"},
        verdicts=[], sign_offs=[], mnemo_version="1", model_version="m",
        created_at="2026-01-01", self_eval={"confidence": "high"}, manifest=_COMPLETE)
    assert cert["schema"] == "mnemo.cert.v3"
    assert cert["execution_manifest"] == _COMPLETE
    assert cert["verdict"] == "apto"


def test_acta_v3_run_vacio_sin_manifiesto_es_sin_confirmar():
    cert = build_certificate(
        run={"org_id": "o", "project": "p", "commit_sha": "c", "run_id": "r"},
        verdicts=[], sign_offs=[], mnemo_version="1", model_version="m",
        created_at="2026-01-01", self_eval={"confidence": "high"}, manifest=None)
    assert cert["verdict"] == "sin_confirmar"
    assert cert["execution_manifest"] is None


def test_manifiesto_declara_fallos_sin_verdicts_es_sin_confirmar():
    # cabecera declara fallos pero triaje vacío (parser no extrajo) → sin_confirmar, no apto
    m = {"total": 3, "passed": 0, "failed": 3, "skipped": 0, "complete": True}
    assert compute_verdict([], confidence="high", manifest=m) == "sin_confirmar"


def test_flaky_triado_con_manifiesto_completo_sigue_apto():
    # flaky triado (verdicts NO vacío) no se convierte en sin_confirmar por la guarda de failed
    verdicts = [{"category": "flaky", "requires_approval": False}]
    m = {"total": 3, "passed": 2, "failed": 0, "flaky": 1, "complete": True}
    assert compute_verdict(verdicts, confidence="high", manifest=m) == "apto"


def test_no_green_when_everything_skipped_even_for_legacy_manifest():
    from src.ingest.summary import summarize
    summary = summarize("junit", b'<testsuite tests="1" skipped="1"><testcase><skipped/></testcase></testsuite>')
    assert not summary.complete
    for confidence in ("low", "medium", "high"):
        for bad in (dict(total=1, skipped=1), dict(total=2, passed=1), dict(total=0)):
            assert compute_verdict([], confidence=confidence, manifest={**bad, "complete": True}) == "sin_confirmar"
