"""Verification guard tests outside the backend autouse fixture tree."""

import json
import os
from pathlib import Path
import signal
import subprocess
import sys
from unittest.mock import patch
from uuid import UUID

import psycopg
import pytest

from scripts import smoke_breakdown
from scripts.verification_postgres import Cluster, VerificationError, recover, runs, validate_target

BACKEND = Path(__file__).resolve().parents[1]
RUNNER = BACKEND / "scripts" / "verify_postgres.py"
HISTORICAL_EMAIL = "breakdown-smoke@example.test"
SYNTHETIC_APPLICATION_URL = "postgresql://customer:example-secret@application.invalid/app"


def child_environment():
    return {"PATH": os.environ.get("PATH", os.defpath), "DATABASE_URL": SYNTHETIC_APPLICATION_URL}


@pytest.fixture
def no_connection(monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("Target was not rejected before connecting")

    monkeypatch.setattr(psycopg, "connect", forbidden)


@pytest.mark.parametrize("value", [
    SYNTHETIC_APPLICATION_URL,
    "postgres://other:example-secret@alias.invalid/app?hostaddr=192.0.2.10",
    "host=application.invalid dbname=app user=customer password=example-secret",
    "service=application",
    "postgresql:///misleading_test?host=%2Ftmp",
    "postgresql://other:example-secret@application.invalid/misleading_smoke",
    "",
    "malformed password=example-secret",
])
@pytest.mark.parametrize("variable", ["TEST_DATABASE_URL", "SMOKE_DATABASE_URL"])
def test_arbitrary_overrides_refused_before_connection(monkeypatch, no_connection, variable, value):
    monkeypatch.setenv(variable, value)
    with pytest.raises(VerificationError, match=f"Unset {variable}") as error:
        with Cluster().running():
            pytest.fail("An unsafe cluster was opened")
    assert "example-secret" not in str(error.value)


@pytest.mark.parametrize("key", ["PGSERVICE", "PGHOST", "PGHOSTADDR", "PGOPTIONS", "PGPASSWORD"])
def test_libpq_defaults_cannot_redirect_validation(monkeypatch, no_connection, key):
    monkeypatch.setenv(key, "example-secret")
    with pytest.raises(VerificationError, match="Ambient PG settings") as error:
        validate_target(Path("/tmp/misleading_test"))
    assert "example-secret" not in str(error.value)


def test_python_smoke_entry_refuses_missing_target_in_both_modes(no_connection):
    for live in (False, True):
        with pytest.raises(VerificationError, match="provisioner-issued target"):
            smoke_breakdown.run_smoke(Path("/tmp/unverified_smoke"), live=live)


def test_plain_pytest_refuses_missing_disposable_workflow():
    result = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "tests/test_database.py"],
        env=child_environment(), cwd=BACKEND, capture_output=True, text=True, timeout=20,
    )
    assert result.returncode == 4
    assert "verify_postgres.py pytest" in result.stderr
    assert "example-secret" not in result.stdout + result.stderr


@pytest.mark.parametrize("sql, reason", [
    ("DROP TABLE mih_verify.ownership", "marker"),
    ("CREATE SCHEMA unexpected", "schema"),
    ("GRANT CREATE ON SCHEMA mih_verify TO mih_workload", "role"),
    ("GRANT USAGE ON SCHEMA public TO PUBLIC", "schema"),
])
def test_rejects_unmarked_or_unexpected_database(sql, reason):
    with Cluster().running() as cluster, cluster.database() as target:
        with cluster._admin(target.record_path.stem) as conn:
            conn.execute(sql)
        with pytest.raises(VerificationError, match=reason):
            validate_target(target.record_path)


def test_workload_role_cannot_touch_provisioner_marker_or_maintenance_database():
    with Cluster().running() as cluster, cluster.database() as target:
        with psycopg.connect(target.database_url, autocommit=True) as conn:
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                conn.execute("DELETE FROM mih_verify.ownership")
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                conn.execute("CREATE SCHEMA elsewhere")
        with pytest.raises(psycopg.OperationalError):
            psycopg.connect(target.database_url, dbname="postgres")


def _seed_sentinel(target):
    # Import the same schema used by startup with dotenv and ambient credentials disabled.
    with patch.dict(os.environ, {"DATABASE_URL": target.database_url}, clear=True), patch(
        "pydantic_settings.sources.DotEnvSettingsSource._read_env_files", return_value={}
    ):
        from app.database import SCHEMA

    with psycopg.connect(target.database_url) as conn:
        for statement in SCHEMA.split(";"):
            if statement.strip():
                conn.execute(statement)
        conn.execute("CREATE TABLE public.sentinel (value text)")
        conn.execute("INSERT INTO public.sentinel VALUES ('preserve')")
        conn.execute(
            "INSERT INTO users (name,email,password_hash,created_at) VALUES (%s,%s,%s,%s)",
            ("Sentinel", HISTORICAL_EMAIL, "sentinel", "2026-12-10"),
        )


def _assert_sentinel(target):
    with psycopg.connect(target.database_url) as conn:
        assert conn.execute("SELECT value FROM public.sentinel").fetchall() == [("preserve",)]
        assert conn.execute(
            "SELECT name FROM users WHERE email = %s", (HISTORICAL_EMAIL,)
        ).fetchall() == [("Sentinel",)]


def test_smoke_preserves_unrelated_records_on_success_failure_and_collision(monkeypatch, capsys):
    class FailingProvider(smoke_breakdown.FakeBreakdownProvider):
        async def generate_json(self, **kwargs):
            from app.ai.errors import AIError

            self.generation_attempts += 1
            self.last_upstream_status = 503
            raise AIError("ai_unavailable")

    with Cluster().running() as neighbor, neighbor.database() as external:
        _seed_sentinel(external)
        with Cluster().running() as cluster, cluster.database() as target:
            _seed_sentinel(target)
            assert smoke_breakdown.run_smoke(target.record_path, live=False) == 0
            report = json.loads(capsys.readouterr().out)
            assert report["full_capacity"]["generation_attempts"] == 0
            assert report["generation_attempts"] == 4
            assert report["persistence_check"]["unchanged"]
            _assert_sentinel(target)

            assert smoke_breakdown.run_smoke(target.record_path, live=False, fake_provider=FailingProvider()) == 1
            report = json.loads(capsys.readouterr().out)
            assert report["stopped_early"]
            assert report["scenarios"][0]["upstream_status"] == 503
            _assert_sentinel(target)

            # Force an exact match with the first run's newly generated synthetic email.
            with psycopg.connect(target.database_url) as conn:
                emails = conn.execute("SELECT email FROM users ORDER BY id").fetchall()
                assert len(emails) == 3
                assert len(set(emails)) == 3
            existing = emails[1][0]
            suffix = existing.removeprefix("breakdown-smoke-").removesuffix("@example.test")
            monkeypatch.setattr(smoke_breakdown, "uuid4", lambda: UUID(hex=suffix))
            with pytest.raises(psycopg.errors.UniqueViolation):
                smoke_breakdown.run_smoke(target.record_path, live=False)
            with psycopg.connect(target.database_url) as conn:
                assert conn.execute("SELECT email FROM users ORDER BY id").fetchall() == emails
            _assert_sentinel(target)
        assert not target.record_path.parent.exists()
        _assert_sentinel(external)


def test_cleanup_failure_stops_run_without_touching_neighbor(monkeypatch):
    attempted = []

    def block(name, oid):
        attempted.append((name, oid))
        raise psycopg.OperationalError("example-secret")

    with Cluster().running() as neighbor, neighbor.database() as sentinel:
        _seed_sentinel(sentinel)
        with pytest.raises(VerificationError, match="Database cleanup failed") as error:
            with Cluster().running() as cluster:
                monkeypatch.setattr(cluster, "_drop_database", block)
                with cluster.database():
                    pass
        assert len(attempted) == 1
        assert "example-secret" not in str(error.value)
        assert not cluster.run.exists()
        _assert_sentinel(sentinel)


def test_partial_initialization_is_cleaned_up(monkeypatch):
    def fail(*args):
        raise psycopg.OperationalError("example-secret")

    with pytest.raises(VerificationError, match="Database setup failed"):
        with Cluster().running() as cluster:
            monkeypatch.setattr(cluster, "_configure_database", fail)
            with cluster.database():
                pytest.fail("Partially initialized database was accepted")
    assert not cluster.run.exists()


def test_repeat_and_parallel_runs_use_independent_postgres_targets():
    from concurrent.futures import ThreadPoolExecutor

    def run():
        result = subprocess.run(
            [sys.executable, str(RUNNER), "smoke-breakdown", "--fake"],
            cwd=BACKEND, env=child_environment(), capture_output=True, text=True, timeout=45,
        )
        assert result.returncode == 0, result.stderr
        assert json.loads(result.stdout)["persistence_check"]["unchanged"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(lambda _: run(), range(2)))
    run()


INTERRUPTED_SMOKE = """
import time
from scripts import smoke_breakdown
from scripts.verification_postgres import Cluster
from scripts.verify_postgres import Interrupted, handle_termination

seed = smoke_breakdown._seed
def pause_after_commit(database, token):
    seed(database, token)
    print(cluster.run.name, flush=True)
    time.sleep(60)

smoke_breakdown._seed = pause_after_commit
try:
    with handle_termination(), Cluster().running() as cluster, cluster.database() as target:
        smoke_breakdown.run_smoke(target.record_path, live=False)
except Interrupted as error:
    raise SystemExit(128 + error.signum) from None
"""


@pytest.mark.parametrize("signum", [signal.SIGINT, signal.SIGTERM, signal.SIGKILL])
def test_interrupted_smoke_disposes_or_recovers_only_its_run(signum):
    with Cluster().running() as neighbor, neighbor.database() as sentinel:
        _seed_sentinel(sentinel)
        with subprocess.Popen(
            [sys.executable, "-c", INTERRUPTED_SMOKE], cwd=BACKEND, env=child_environment(),
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        ) as process:
            try:
                from select import select

                ready, _, _ = select([process.stdout], [], [], 30)
                assert ready, "Smoke did not reach committed seeding"
                run_id = process.stdout.readline().strip()
                assert (run_id, "active") in runs()
                with pytest.raises(VerificationError, match="still active"):
                    recover(run_id)
                process.send_signal(signum)
                _, diagnostics = process.communicate(timeout=20)
                assert "example-secret" not in diagnostics
                if signum == signal.SIGKILL:
                    assert process.returncode == -signum
                    assert (run_id, "inactive") in runs()
                    recover(run_id)
                else:
                    assert process.returncode == 128 + signum
                assert all(other != run_id for other, _ in runs())
                _assert_sentinel(sentinel)
            finally:
                if process.poll() is None:
                    process.terminate()
                    process.communicate(timeout=20)
