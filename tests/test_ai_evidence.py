from unittest.mock import Mock, patch

from src.ai.evidence import verified_ids
from src.testplan.agent import generate_test_plan
from src.onboarding.agent import summarize_domain


def test_only_unique_ids_from_this_request():
    context = [{"id": "a"}]
    assert verified_ids(["a", {}, "b", "a"], context) == ["a"]
    assert verified_ids("a", context) == []


def test_project_plan_discloses_missing_support_and_invalid_cases():
    service = Mock()
    service.search_unified.return_value = [{"id": "a"}]
    case = dict(title="Login", steps="abc", level="api", priority="alta",
                expected="ok", automatable=True)
    with patch("src.testplan.agent.generate_structured", return_value={
            "cases": [case], "citations": ["b"], "risks": ["risk", {}]}):
        plan = generate_test_plan(knowledge_service=service, user_id="u", org_id="o",
                                  project="A", hu_text="Login")
    assert service.search_unified.call_args.kwargs["project"] == "A"
    assert plan["cases"] == plan["citations"] == []
    assert plan["risks"] == ["risk"]
    assert len(plan["gaps"]) == 2


def test_summary_omits_uncited_claims():
    service = Mock()
    service.search_unified.return_value = [{"id": "a"}]
    with patch("src.onboarding.agent.generate_structured",
               return_value={"rules": ["inventada"], "citations": ["b"]}):
        summary = summarize_domain(knowledge_service=service, user_id="u", org_id="o", topic="Login")
    assert summary["rules"] == summary["citations"] == []


def test_outside_prompt_and_private_items_are_never_valid_citations():
    from src.ai.nl_query import answer_over_sources
    from src.ai.generate import MAX_CONTEXT_SOURCES

    sources = [{"id": kind, "kind": kind, "content": "privado"} for kind in ("dato_prueba", "contacto")]
    sources += [{"id": str(i), "content": "visible"} for i in range(MAX_CONTEXT_SOURCES + 1)]
    with patch("src.ai.nl_query.generate_structured", return_value={
            "answer": "Inventada", "citations": ["contacto", {}, str(MAX_CONTEXT_SOURCES)]}) as llm:
        out = answer_over_sources(question="q", sources=sources)
    assert len(llm.call_args.kwargs["context"]) == MAX_CONTEXT_SOURCES
    assert "privado" not in str(llm.call_args.kwargs["context"])
    assert out["citations"] == [] and out["answer"] != "Inventada"
