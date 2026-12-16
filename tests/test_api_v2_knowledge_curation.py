"""Tests de los endpoints de curación: PATCH/DELETE /v2/knowledge/{id} + filtros del GET."""
from unittest.mock import MagicMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

import src.api_v2 as api_v2
from src.security import AuthenticatedUser


def _user():
    return AuthenticatedUser(user_id="user-1", email="t@e.com", claims={})


def make_client(repo):
    app = FastAPI()
    app.include_router(api_v2.router)
    app.dependency_overrides[api_v2.get_current_user] = _user
    app.dependency_overrides[api_v2.get_knowledge_repo] = lambda: repo
    return TestClient(app)


ITEM = {"id": "k1", "kind": "leccion", "title": "T", "status": "activo",
        "tags": [], "confidence": "confirmado", "created_at": "2026-07-22T00:00:00"}


def test_patch_updates_and_returns_item():
    repo = MagicMock()
    repo.update_item.return_value = dict(ITEM, title="Editado")
    client = make_client(repo)
    r = client.patch("/v2/knowledge/k1", json={"org_id": "o1", "title": "Editado"})
    assert r.status_code == 200 and r.json()["title"] == "Editado"
    kw = repo.update_item.call_args.kwargs
    assert kw["item_id"] == "k1" and kw["org_id"] == "o1"
    assert kw["fields"] == {"title": "Editado"}       # exclude_unset: solo lo enviado


def test_patch_status_obsoleto():
    repo = MagicMock()
    repo.update_item.return_value = dict(ITEM, status="obsoleto")
    client = make_client(repo)
    r = client.patch("/v2/knowledge/k1", json={"org_id": "o1", "status": "obsoleto"})
    assert r.status_code == 200 and r.json()["status"] == "obsoleto"


def test_patch_none_is_404():
    repo = MagicMock()
    repo.update_item.return_value = None              # sin permiso o no existe
    client = make_client(repo)
    r = client.patch("/v2/knowledge/k1", json={"org_id": "o1", "title": "x"})
    assert r.status_code == 404


def test_patch_invalid_value_is_400():
    repo = MagicMock()
    repo.update_item.side_effect = ValueError("status inválido")
    client = make_client(repo)
    r = client.patch("/v2/knowledge/k1", json={"org_id": "o1", "status": "borrado"})
    assert r.status_code == 400


def test_delete_ok():
    repo = MagicMock()
    repo.delete_item.return_value = True
    client = make_client(repo)
    r = client.delete("/v2/knowledge/k1", params={"org_id": "o1"})
    assert r.status_code == 200 and r.json() == {"deleted": True}


def test_delete_no_permission_is_404():
    repo = MagicMock()
    repo.delete_item.return_value = False
    client = make_client(repo)
    r = client.delete("/v2/knowledge/k1", params={"org_id": "o1"})
    assert r.status_code == 404


def test_list_passes_project_and_status_filters():
    repo = MagicMock()
    repo.list_items.return_value = []
    client = make_client(repo)
    r = client.get("/v2/knowledge", params={"org_id": "o1", "project": "web",
                                            "status": "obsoleto"})
    assert r.status_code == 200
    kw = repo.list_items.call_args.kwargs
    assert kw["project"] == "web" and kw["status"] == "obsoleto"


def test_explicit_null_and_stale_revision():
    repo = MagicMock()
    repo.update_item.side_effect = api_v2.RevisionConflict()
    result = make_client(repo).patch("/v2/knowledge/k1", json={
        "org_id": "o1", "expected_revision": 2, "domain": None,
    })
    assert result.status_code == 409
    assert repo.update_item.call_args.kwargs["fields"] == {"domain": None, "expected_revision": 2}


def test_missing_or_inaccessible_history():
    repo = MagicMock()
    repo.revisions.return_value = []
    assert make_client(repo).get("/v2/knowledge/k1/revisions?org_id=o1").status_code == 404
    repo.revisions.assert_called_once_with(user_id="user-1", org_id="o1", item_id="k1")


def test_insights_require_project_and_read_only_current_user():
    repo = MagicMock()
    client = make_client(repo)
    url = "/v2/knowledge/insights?org_id=o"
    assert client.get(url).status_code == 422
    assert client.get(url + "&project=A&days=0").status_code == 422
    repo.insights.return_value = None
    assert client.get(url + "&project=A").status_code == 404
    repo.insights.assert_called_once_with(user_id="user-1", org_id="o", project="A", days=90)
    repo.insights.return_value = {"analyzed": 1}
    assert client.get(url + "&project=A").json() == {"analyzed": 1}


def test_regression_requires_change_and_project_and_validates_limit():
    repo = MagicMock()
    client = make_client(repo)
    url = "/v2/test-plan/regression"
    payload = {"org_id": "o", "project": "A", "story": "Pagos"}
    for change in ({"project": " "}, {"story": " "}, {"limit": 51}, {"changes": "x" * 60001}):
        assert client.post(url, json={**payload, **change}).status_code == 422
    repo.regression.assert_not_called()
    repo.regression.return_value = None
    assert client.post(url, json=payload).status_code == 404
    repo.regression.assert_called_once_with(user_id="user-1", **payload, changes="", limit=10)
    repo.regression.return_value = {"matched": 0}
    assert client.post(url, json=payload).json() == {"matched": 0}
