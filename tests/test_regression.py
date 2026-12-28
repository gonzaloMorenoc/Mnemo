import pytest

from src.testplan.regression import _change, recommend


def item(key="k", **values):
    return {**dict(id=key, project="A", title="Límite de pago", domain="checkout", revision=3,
                   kind="riesgo", status="activo", tags=["test:otp"]), **values}


def result(name="otp", run=1, status="pass", **values):
    return dict(test_name=name, status=status, run_id=str(run), ran_at=run, **values)


def test_story_ranks_memory_risk_and_failures_without_recommending_unrelated_failures():
    results = [result("checkoutWorks"), result("unrelated", status="fail"), result(),
               result(status="fail"), result(run=2, status="fail", family_id="f")]
    out = recommend([item(defect_family_id="f")], results, project="A", story="Como usuario quiero pagar en checkout")
    first, second = out["recommendations"]
    assert (first["name"], second["name"]) == ("otp", "checkoutWorks")
    assert first["failures"] == first["runs"] == 2
    assert len(first["sources"]) == 1 and first["sources"][0]["via"] == "tag"
    assert first["score"] == sum(first["weights"].values())
    assert first["sources"][0]["revision"] == 3
    assert first["score"] > second["score"]


def test_diff_file_match_and_family_link_ignore_unchanged_lines():
    diff = "diff --git a/src/pay.ts b/src/pay.ts\n--- a/src/pay.ts\n+++ b/src/pay.ts\n@@ -1 +1 @@\n unchanged\n+retryCard()"
    items = [item(tags=["path:src/pay.ts"], defect_family_id="f")]
    results = [result(file="src/pay.ts", family_id="f"), result("unchanged"), result("retryCard")]
    out = recommend(items, results, project="A", changes=diff)
    first, second = out["recommendations"]
    assert first["weights"]["file"] and first["sources"][0]["rule"] == "path"
    assert first["sources"][0]["via"] == "family"
    assert second["matches"] == ["card", "retry"]


def test_never_invents_test_or_exposes_foreign_or_private_content():
    rows = [item(project="B"), item(kind="contacto"), item(kind="dato_prueba"),
            item(status="obsoleto"), item("shared", project=None, tags=["test:foreign"])]
    report = recommend(rows, [], story="checkout", project="A")
    assert report["recommendations"] == [] and report["unlinked_count"] == 1
    assert "foreign" not in repr(report)
    scoped = recommend([item()], [], story="checkout", project="A")["recommendations"][0]
    assert not scoped["observed"] and scoped["status"] == "unknown"


def test_limit_stable_order_evidence_and_unlinked():
    rows = [item(tags=[], approach="Control de intentos fallidos")]
    results = [result("retryZulu"), result("retryAlpha")]
    report = recommend(rows, results, project="A", story="retry intentos fallidos", limit=1, partial=True)
    assert report["partial"] and report["matched"] == 2
    assert len(report["recommendations"]) == 1 and report["recommendations"][0]["name"] == "retryAlpha"
    assert report["unlinked_count"] == 1
    assert not recommend([], results, story="Como usuario quiero", project="A")["recommendations"]


@pytest.mark.parametrize("path", ["public/logo.png", "public/my logo.png", "a/img b/mark.png"])
def test_git_headers_keep_explicit_path_recommendations(path):
    header = f"diff --git a/{path} b/{path}\n"
    items = [item(tags=[f"path:{path}", "test:checkLogo"])]
    expected = recommend(items, [], project="A", changes=path)
    assert expected["recommendations"][0]["sources"][0]["rule"] == "path"
    for patch in (
        header + f"--- a/{path}\t\n+++ b/{path}\t\n@@ -1 +1 @@\n-old\n+new",
        header + f"index abc..def 100644\nBinary files a/{path} and b/{path} differ",
        header + "old mode 100644\nnew mode 100755",
    ):
        assert _change(patch)[0] == {path}
        assert recommend(items, [], project="A", changes=patch) == expected


def test_git_quoted_names_and_renames_keep_real_directories():
    assert _change(r'diff --git "a/caf\303\251.png" "b/caf\303\251.png"')[0] == {"café.png"}
    rename = ("diff --git a/a/old name b/b/new name\n"
              "rename from a/old name\nrename to b/new name\n")
    assert _change(rename)[0] == {"a/old name", "b/new name"}
    assert _change("--- /dev/null\n+++ b/b/new name\t")[0] == {"b/new name"}


def test_impact_counts_all_paths_before_candidate_limit_and_does_not_infer_coverage_from_text():
    rows = [item(tags=["path:src/pay.ts", "test:charge"]),
            item("b", tags=["path:src/tax.ts", "test:taxPreview"]),
            item("c", tags=["path:src/cart.ts"], defect_family_id="f")]
    results = [result("charge", status="skipped"), result("refund", family_id="f"),
               result("checkout", file="spec/run.py", status="fail"), result("paymentHistory")]
    out = recommend(rows, results, project="A", limit=1,
                    changes="src/pay.ts\nsrc/tax.ts\nsrc/cart.ts\nspec/run.py\nsrc/payment.ts")
    impact = out["impact"]
    assert impact["counts"] == {"executed": 2, "declared": 2, "unlinked": 1}
    assert impact["paths"][0]["path"] == "src/payment.ts"
    assert impact["direct"] == 4 and impact["unverified"] == 2 and impact["failing"] == 1
    assert len(out["recommendations"]) == 1 and out["matched"] == 5


def test_impact_distinguishes_prior_failure_from_latest_result_and_filters_private_sources():
    results = [result("otp", run=1, status="fail"), result("otp", run=2)]
    out = recommend([item(), item("secret", kind="dato_prueba", tags=["path:src/auth", "test:otp"]),
                     item("other", project="B", tags=["path:src/auth", "test:otp"])],
                    results, project="A", story="checkout", changes="src/auth")
    row, = out["recommendations"]
    assert row["last_failure_id"] == "1" and row["last_run_id"] == "2"
    assert row["relation"] == "context" and row["executed"]
    assert out["impact"]["counts"]["unlinked"] == 1
    assert "secret" not in repr(out)


def test_impact_preserves_unmapped_renames_and_never_echoes_diff_body():
    patch = "diff --git a/old.ts b/new.ts\nrename from old.ts\nrename to new.ts\n@@ -1 +1 @@\n+secretValue = 234"
    out = recommend([], [result(file="old.ts")], project="A", changes=patch)
    assert [row["path"] for row in out["impact"]["paths"]] == ["new.ts", "old.ts"]
    assert out["recommendations"][0]["files"] == ["old.ts"]
    assert "secretValue" not in repr(out)


def test_hunk_content_is_not_exposed_as_a_changed_path():
    diff = "--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n--- variable\n+++ counter"
    out = recommend([], [], changes=diff, project="A")
    assert [row["path"] for row in out["impact"]["paths"]] == ["a.py"]


def test_unified_diff_without_git_headers_keeps_subsequent_paths():
    patch = "--- a/a.py\n+++ b/a.py\n@@ -1,2 +1,2 @@\n same\n-before\n+after\n--- a/b.py\n+++ b/b.py\n@@ -0,0 +1 @@\n+added"
    assert _change(patch)[0] == {"a.py", "b.py"}
