import os
import uuid

import psycopg
import pytest
from dotenv import load_dotenv

pytestmark = pytest.mark.integration
load_dotenv()

from src.defects.repository import AssuranceRepository

DBURL = os.getenv("DATABASE_URL", "")


@pytest.fixture
def org():
    if not DBURL:
        pytest.skip("DATABASE_URL not configured")
    user_id = str(uuid.uuid4())
    with psycopg.connect(DBURL) as conn:
        with conn.cursor() as cur:
            cur.execute("insert into auth.users (id, email, role, aud, created_at, updated_at)"
                        " values (%s, %s, 'authenticated', 'authenticated', now(), now())",
                        (user_id, f"dedup-{user_id[:8]}@test.internal"))
            cur.execute("insert into public.organizations (name, created_by) values (%s,%s) returning id",
                        ("dedup-org-" + user_id[:8], user_id))
            org_id = str(cur.fetchone()[0])
        conn.commit()
    yield {"user_id": user_id, "org_id": org_id}
    with psycopg.connect(DBURL) as conn:
        with conn.cursor() as cur:
            cur.execute("delete from public.organizations where id=%s", (org_id,))
            cur.execute("delete from auth.users where id=%s", (user_id,))
        conn.commit()


def test_same_run_uid_dedups_without_error(org):
    repo = AssuranceRepository(DBURL)
    ruid = "run-" + uuid.uuid4().hex
    args = dict(user_id=org["user_id"], org_id=org["org_id"], project="web",
                source="playwright", commit_sha="sha1", run_uid=ruid,
                items=[], results=[], snapshots=[])
    first = repo.ingest_ci_run(**args)
    second = repo.ingest_ci_run(**args)   # misma entrega — NO debe lanzar UniqueViolation
    assert second["deduplicated"] is True
    assert second["run_id"] == first["run_id"]


@pytest.mark.parametrize("order", [(1, 2), (2, 1)])
def test_partes_consolidan_sin_perder_fallos(org, order):
    from unittest.mock import Mock
    from src.ci.ingestion_service import CiIngestionService
    from src.ci.models import CiRunArtifact, CiTestResult
    from src.ci.parts import DeliveryConflict
    from src.certify.repository import CertificateRepository

    repo = AssuranceRepository(DBURL)
    embedder = Mock()
    embedder.embed.return_value = [1.0] + [0.0] * 383
    svc = CiIngestionService(repo=repo, embedder=embedder)

    def send(i, status=None):
        artifact = CiRunArtifact(
            org_id=org["org_id"], project="payments", commit_sha="a"*40, run_uid="gh-123-1",
            part_index=i, part_count=2, tests=[CiTestResult(
                test_name=f"case-{i}", status=status or ("pass" if i == 1 else "fail"))])
        return svc.ingest_artifact(user_id=org["user_id"], artifact=artifact)

    first = send(order[0])
    args = dict(user_id=org["user_id"], run_id=first["run_id"])
    cert = CertificateRepository()
    assert first["pending_parts"] == 1
    assert not cert.get_run_meta(**args)["manifest"]["complete"]
    assert send(order[0])["deduplicated"]
    last = send(order[1])
    assert last["pending_parts"] == 0 and last["run_id"] == first["run_id"]
    assert send(order[1])["deduplicated"]
    with pytest.raises(DeliveryConflict):
        send(1, "fail")
    manifest = cert.get_run_meta(**args)["manifest"]
    assert manifest["complete"] and manifest["total"] == 2 and manifest["failed"] == 1
    assert repo.count_failures_for_run(**args) == 1


def test_same_report_different_sha(org):
    from unittest.mock import Mock
    from src.defects.ingestion_service import IngestionService
    svc = IngestionService(repo=AssuranceRepository(DBURL), embedder=Mock())
    args = dict(**org, project="p", source="junit",
                data=b'<testsuite tests="1"><testcase name="a"/></testsuite>')
    a = svc.ingest_report(**args, commit_sha="a"*40)
    b = svc.ingest_report(**args, commit_sha="b"*40)
    assert a["run_id"] != b["run_id"]
    assert svc.ingest_report(**args, commit_sha="b"*40)["deduplicated"]


def test_concurrent_parts_are_serialized(org):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from unittest.mock import Mock
    from src.ci.ingestion_service import CiIngestionService
    from src.ci.models import CiRunArtifact, CiTestResult

    service = CiIngestionService(repo=AssuranceRepository(DBURL), embedder=Mock())
    ready = Barrier(2, timeout=10)

    def send(index):
        part = CiRunArtifact(
            org_id=org["org_id"], project="p", commit_sha="c"*40,
            run_uid="matrix", part_index=index, part_count=2,
            tests=[CiTestResult(test_name=f"case-{index}", status="pass")])
        ready.wait()
        return service.ingest_artifact(user_id=org["user_id"], artifact=part)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, [1, 2]))
    assert len({r["run_id"] for r in results}) == 1
    assert sorted((r["pending_parts"], r["results_recorded"]) for r in results) == [(0, 2), (1, 1)]
