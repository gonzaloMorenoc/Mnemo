from src.certify.render import render_html

_CERT = {
    "schema": "mnemo.cert.v1",
    "identity": {"org_id": "o", "project": "web", "commit_sha": "abc123",
                 "run_id": "r1", "created_at": "2026-06-25T00:00:00Z",
                 "mnemo_version": "0.4.0", "model_version": "llama3"},
    "verdict": "no-apto", "risk_score": 72,
    "breakdown": {"real": 2, "flaky": 1, "maintenance": 0, "infra": 0, "unknown": 0},
    "evidence": [{"failure_id": "fa", "category": "real", "confidence": 0.9,
                  "rule_applied": "R5_real_novel", "requires_approval": False}],
    "sign_offs": [], "self_eval": None,
}


def test_render_pdf_returns_pdf_bytes():
    from src.certify.render import render_pdf
    cert = {
        "verdict": "apto", "risk_score": 12,
        "identity": {"project": "demo", "commit_sha": "abc123", "run_id": "r1",
                     "created_at": "2026-06-27", "mnemo_version": "1.0", "model_version": "m1"},
        "breakdown": {"real": 1}, "evidence": [], "self_eval": {},
    }
    out = render_pdf(cert, "SIG==")
    assert isinstance(out, bytes)
    assert out[:5] == b"%PDF-"


def test_render_html_pulido_mantiene_contenido_y_marca():
    from src.certify.render import render_html
    html = render_html({"verdict": "apto", "risk_score": 12, "identity": {}, "breakdown": {},
                        "evidence": [], "self_eval": {}}, "SIG==")
    assert "Mnemo" in html
    assert "apto" in html
    assert "SIG==" in html  # la firma


def test_render_contains_key_fields():
    html = render_html(_CERT, "sig-b64")
    assert "<html" in html.lower()
    assert "no-apto" in html and "72" in html
    assert "web" in html and "abc123" in html
    assert "real" in html and "fa" in html
    assert "sig-b64" in html


def test_render_escapes_nothing_breaks_on_empty_evidence():
    cert = {**_CERT, "evidence": [], "verdict": "apto", "risk_score": 0}
    html = render_html(cert, "s")
    assert "apto" in html


def test_render_sin_confirmar_no_muestra_risk_0_y_pinta_manifiesto():
    cert = {
        "verdict": "sin_confirmar", "risk_score": 0,
        "identity": {"project": "web", "commit_sha": "c", "run_id": "r", "created_at": "t",
                     "mnemo_version": "1", "model_version": "m"},
        "breakdown": {}, "evidence": [], "sign_offs": [], "self_eval": None,
        "execution_manifest": {"total": 128, "passed": 120, "failed": 5, "skipped": 3,
                               "flaky": 0, "complete": True, "source_format": "junit"},
    }
    html = render_html(cert, "sig")
    # Riesgo NO debe ser "0" para sin_confirmar; usa la raya (—)
    assert "Risk score:</strong> 0" not in html
    assert "&mdash;" in html
    assert "no prueba una ejecución completa" in html
    # El manifiesto SÍ aparece en el acta descargable
    assert "128 tests" in html and "junit" in html


def test_render_lleva_marca_mtp_y_key_id():
    cert = {**_CERT, "identity": {**_CERT["identity"], "key_id": "946152583e361f1e"}}
    html = render_html(cert, "sig-b64")
    assert "#101246" in html          # azul MTP en la cabecera
    assert "946152583e361f1e" in html  # con qué clave se firmó


def test_pie_sin_host_configurado_no_inventa_una_url():
    html = render_html(_CERT, "sig")
    assert "https:///" not in html
    assert "Verificar acta" in html


def test_pie_usa_el_host_publico_cuando_esta_configurado():
    html = render_html(_CERT, "sig", public_url="https://mnemo.app")
    assert "https://mnemo.app/verify" in html


def test_pdf_preserves_evidence_and_treats_data_as_literal_text():
    import io
    import pypdf
    from src.certify.render import render_pdf

    cert = {**_CERT, "disclaimer": "Revisión #text(123)", "evidence": _CERT["evidence"] * 90,
            "identity": {**_CERT["identity"], "key_id": "test-key"}}
    content = render_pdf(cert, "SIG==", "https://mnemo.app")
    document = pypdf.PdfReader(io.BytesIO(content))
    assert len(document.pages) > 1
    text = " ".join(page.extract_text() for page in document.pages)
    for value in ("Revisión #text(123)", "abc123", "test-key", "SIG==", "https://mnemo.app/verify"):
        assert value in text
    assert text.count("0.9") == 90


def test_pdf_preserves_long_failure_ids_and_full_signature():
    import io
    import pypdf
    from src.certify.render import render_pdf

    identifier = "f001e45a-4db4-4572-9e72-99d32c2e8261"
    signature = "QAZ29KmYcE" * 8 + "aWxpYQ=="
    cert = {**_CERT, "evidence": [{**_CERT["evidence"][0], "failure_id": identifier}]}
    pdf = pypdf.PdfReader(io.BytesIO(render_pdf(cert, signature)))
    text = pdf.pages[0].extract_text().replace("\u200b", "")
    assert identifier in "".join(text.split())
    assert signature in text
