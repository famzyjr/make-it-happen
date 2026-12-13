"""Regression coverage for the independent Phase 1.1 audit findings."""

import json
import os
import signal
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from unittest.mock import patch

import psycopg
import pytest
from psycopg import sql

from scripts import smoke_breakdown
from scripts import verification_postgres as pg
from test_postgres_safety import (
    BACKEND,
    RUNNER,
    SYNTHETIC_APPLICATION_URL,
    _assert_sentinel,
    _seed_sentinel,
    child_environment,
)


@pytest.mark.parametrize("access", ["database", "public", "marker", "inherited", "set-role", "owner", "role-admin"])
def test_named_role_access_refused_before_smoke_mutations(access):
    with pg.Cluster().running() as neighbor, neighbor.database() as sentinel:
        _seed_sentinel(sentinel)
        with pg.Cluster().running() as cluster, cluster.database() as target:
            _seed_sentinel(target)
            # The unchanged bootstrap/workload combination is positively accepted.
            assert pg.validate_target(target.record_path) == target
            name = target.record_path.stem
            with cluster._admin(name) as conn:
                conn.execute("CREATE ROLE audit_guest LOGIN")
                if access == "database":
                    conn.execute(sql.SQL("GRANT CONNECT ON DATABASE {} TO audit_guest").format(sql.Identifier(name)))
                    privilege = "has_database_privilege('audit_guest', current_database(), 'CONNECT')"
                elif access in {"public", "marker"}:
                    schema = "public" if access == "public" else pg.MARKER
                    conn.execute(sql.SQL("GRANT USAGE ON SCHEMA {} TO audit_guest").format(sql.Identifier(schema)))
                    privilege = sql.SQL("has_schema_privilege('audit_guest', {}, 'USAGE')").format(sql.Literal(schema))
                elif access == "inherited":
                    # This group has implicit schema access with no target ACL entry.
                    conn.execute("GRANT pg_read_all_data TO audit_guest")
                    privilege = "has_schema_privilege('audit_guest', 'public', 'USAGE')"
                elif access == "set-role":
                    conn.execute("ALTER ROLE audit_guest NOINHERIT")
                    conn.execute("GRANT pg_write_all_data TO audit_guest")
                    privilege = """pg_has_role('audit_guest', 'pg_write_all_data', 'MEMBER')
                                   AND NOT has_schema_privilege('audit_guest', 'public', 'USAGE')"""
                elif access == "owner":
                    conn.execute("ALTER SCHEMA public OWNER TO audit_guest")
                    privilege = "has_schema_privilege('audit_guest', 'public', 'CREATE')"
                else:
                    conn.execute("ALTER ROLE audit_guest CREATEROLE")
                    privilege = "(SELECT rolcreaterole FROM pg_roles WHERE rolname = 'audit_guest')"
                assert conn.execute(sql.SQL("SELECT {} AS usable").format(
                    sql.SQL(privilege) if isinstance(privilege, str) else privilege
                )).fetchone()["usable"]

            fake = smoke_breakdown.FakeBreakdownProvider()
            try:
                with pytest.raises(pg.VerificationError, match="unexpected|shared"):
                    smoke_breakdown.run_smoke(target.record_path, live=False, fake_provider=fake)
                assert fake.generation_attempts == 0
                with target.connect() as conn:
                    assert conn.execute("SELECT count(*) AS accounts FROM users").fetchone()["accounts"] == 1
                _assert_sentinel(target)
                _assert_sentinel(sentinel)
            finally:
                if access == "owner":
                    with cluster._admin(name) as conn:
                        conn.execute("ALTER SCHEMA public OWNER TO mih_provisioner")


@pytest.mark.parametrize("fails", [False, True], ids=["success", "provider-failure"])
def test_overlapping_python_smoke_restores_application_state(monkeypatch, fails):
    from app.ai.errors import AIError

    entered, release = Event(), Event()
    observations = []

    class PausedProvider(smoke_breakdown.FakeBreakdownProvider):
        async def generate_json(self, **kwargs):
            with database.db_session() as conn:
                observations.append(conn.execute("SELECT current_database() AS db").fetchone()["db"])
            entered.set()
            assert release.wait(15)
            if fails:
                self.generation_attempts += 1
                self.last_upstream_status = 503
                raise AIError("ai_unavailable")
            return await super().generate_json(**kwargs)

    with pg.Cluster().running() as one, one.database() as a:
        _seed_sentinel(a)
        with pg.Cluster().running() as two, two.database() as b:
            _seed_sentinel(b)
            from app import database
            from app.config import settings
            from app.routers.captures import get_usage_limiter
            from app.routers.task_breakdown import get_breakdown_service

            with patch.dict(os.environ, {}, clear=True), patch(
                "pydantic_settings.sources.DotEnvSettingsSource._read_env_files", return_value={}
            ):
                from app.main import app

            def sentinel_override():
                return None

            monkeypatch.setitem(app.dependency_overrides, get_breakdown_service, sentinel_override)
            monkeypatch.setitem(app.dependency_overrides, get_usage_limiter, sentinel_override)
            monkeypatch.setattr(settings, "database_url", SYNTHETIC_APPLICATION_URL)
            monkeypatch.setenv("DATABASE_URL", SYNTHETIC_APPLICATION_URL)
            overrides = dict(app.dependency_overrides)
            connector = database.connect

            with patch.object(pg, "validate_target", wraps=pg.validate_target) as validate:
                with ThreadPoolExecutor(max_workers=1) as pool:
                    first = pool.submit(smoke_breakdown.run_smoke, a.record_path, live=False, fake_provider=PausedProvider())
                    try:
                        assert entered.wait(15), "The first call did not reach generation"
                        active_overrides = dict(app.dependency_overrides)
                        with pytest.raises(pg.VerificationError, match="already active"):
                            smoke_breakdown.run_smoke(b.record_path, live=False)
                        assert settings.database_url == a.database_url
                        assert app.dependency_overrides == active_overrides
                        assert os.environ["DATABASE_URL"] == SYNTHETIC_APPLICATION_URL
                        assert [call.args for call in validate.call_args_list] == [(a.record_path,)]
                        with b.connect() as conn:
                            assert conn.execute("SELECT count(*) AS accounts FROM users").fetchone()["accounts"] == 1
                    finally:
                        release.set()
                    assert first.result(timeout=15) == int(fails)

            assert observations == [a.record_path.stem] * (1 if fails else 4)
            assert settings.database_url == SYNTHETIC_APPLICATION_URL
            assert database.connect is connector
            assert app.dependency_overrides == overrides
            assert os.environ["DATABASE_URL"] == SYNTHETIC_APPLICATION_URL

            def record_target(app, provider, mode):
                with database.db_session() as conn:
                    assert conn.execute("SELECT current_database() AS db").fetchone()["db"] == b.record_path.stem
                return original_exercise(app, provider, mode)

            original_exercise = smoke_breakdown._exercise
            with patch.object(smoke_breakdown, "_exercise", record_target):
                assert smoke_breakdown.run_smoke(b.record_path, live=False) == 0
            assert settings.database_url == SYNTHETIC_APPLICATION_URL
            assert database.connect is connector
            assert app.dependency_overrides == overrides
            _assert_sentinel(a)
            _assert_sentinel(b)


@pytest.mark.parametrize("key", ["PGHOSTADDR", "PGSERVICE", "PGPASSWORD", "TEST_DATABASE_URL"])
def test_environment_changes_after_validation_refuse_connections_and_sql_cleanup(monkeypatch, key):
    with pg.Cluster().running() as cluster, cluster.database() as target:
        def fail_connect(*args, **kwargs):
            pytest.fail("Unexpected driver connection after ambient configuration changed")

        with monkeypatch.context() as scope:
            scope.setenv(key, SYNTHETIC_APPLICATION_URL)
            scope.setattr(psycopg, "connect", fail_connect)
            for open_connection in (
                target.connect,
                lambda: pg.validate_target(target.record_path),
                lambda: cluster._admin("postgres"),
                lambda: cluster._drop_database(target.record_path.stem, 1),
            ):
                with pytest.raises(pg.VerificationError) as diagnostic:
                    open_connection()
                assert SYNTHETIC_APPLICATION_URL not in str(diagnostic.value)
        with target.connect() as conn:
            assert conn.execute("SELECT 1 AS ok").fetchone() == {"ok": 1}


def test_ambient_change_during_smoke_refuses_next_workload_connection(monkeypatch):
    with pg.Cluster().running() as cluster, cluster.database() as target:
        _seed_sentinel(target)
        with monkeypatch.context() as scope:
            def introduce_config(app, provider, mode):
                from app import database

                scope.setenv("PGSERVICE", "forbidden")
                scope.setattr(psycopg, "connect", lambda *a, **k: pytest.fail("Driver was reached"))
                with database.db_session():
                    pytest.fail("A DB session must not start with ambient PG settings")

            scope.setattr(smoke_breakdown, "_exercise", introduce_config)
            with pytest.raises(pg.VerificationError, match="Ambient PG settings"):
                smoke_breakdown.run_smoke(target.record_path, live=False)
        _assert_sentinel(target)


def test_late_environment_refuses_sql_cleanup_but_stops_owned_cluster(monkeypatch):
    with monkeypatch.context() as scope:
        with pytest.raises(pg.VerificationError, match="Database cleanup failed"):
            with pg.Cluster().running() as cluster:
                with cluster.database() as target:
                    scope.setenv("PGHOSTADDR", "192.0.2.10")
                    scope.setattr(psycopg, "connect", lambda *a, **k: pytest.fail("Driver was reached"))
    assert not target.record_path.parent.exists()


def test_database_cleanup_refuses_wrong_oid_and_preserves_both_sentinels():
    with pg.Cluster().running() as neighbor, neighbor.database() as sentinel:
        _seed_sentinel(sentinel)
        with pg.Cluster().running() as cluster, cluster.database() as target:
            _seed_sentinel(target)
            with target.connect() as conn:
                oid = conn.execute("SELECT oid FROM pg_database WHERE datname = current_database()").fetchone()["oid"]
            with pytest.raises(pg.VerificationError, match="ownership could not be verified"):
                cluster._drop_database(target.record_path.stem, oid + 1)
            _assert_sentinel(target)
            _assert_sentinel(sentinel)


def test_incomplete_ownership_records_are_not_recovered(monkeypatch, tmp_path):
    monkeypatch.setattr(pg, "_root", lambda: tmp_path)
    invalid_records = (None, '{', '{"run_id": "mismatch"}')
    for index, record in enumerate(invalid_records):
        run = tmp_path / f"{index:032x}"
        run.mkdir(mode=0o700)
        pg._write(run / "lease", "")
        if record is not None:
            pg._write(run / "owner.json", record)
        with pytest.raises(pg.VerificationError):
            pg.recover(run.name)
        assert run.is_dir()
        assert (run.name, "unverified") in pg.runs()


def test_failed_ownership_record_write_unwinds_owned_empty_directory(monkeypatch):
    original = pg._persist_record
    reservation = []

    def fail_owner(path, record):
        if path.name == "owner.json":
            reservation.append(path.parent)
            raise OSError("injected failure")
        original(path, record)

    monkeypatch.setattr(pg, "_persist_record", fail_owner)
    with pytest.raises(OSError, match="injected failure"):
        with pg.Cluster().running():
            pytest.fail("An incomplete reservation started PostgreSQL")
    assert len(reservation) == 1 and not reservation[0].exists()


EARLY_PROBE = """
import json, os, sys, time
from pathlib import Path
from scripts import verification_postgres as pg
from scripts.verify_postgres import Interrupted, handle_termination

phase, ready_file, release_file = sys.argv[1:]
def pause(run, pid=None):
    Path(ready_file).write_text(json.dumps([str(run), pid]))
    while not Path(release_file).exists():
        time.sleep(0.01)

write = pg._write
def before_lease(path, value):
    if phase == "directory" and path.name == "lease":
        pause(path.parent)
    return write(path, value)
pg._write = before_lease

persist = pg._persist_record
def before_persist(path, record):
    if phase == "owner" and path.name == "owner.json":
        pause(path.parent)
    if phase == "initdb" and record.get("phase") == "initialized":
        pause(path.parent)
    return persist(path, record)
pg._persist_record = before_persist

identity = pg._process_identity
def before_identity(pid, run):
    if phase == "process":
        pause(run, pid)
    return identity(pid, run)
pg._process_identity = before_identity

try:
    with handle_termination(), pg.Cluster().running():
        raise AssertionError("early interruption did not take effect")
except Interrupted as error:
    raise SystemExit(128 + error.signum) from None
"""


def _read_barrier(path, process):
    import time

    deadline = time.monotonic() + 30
    while time.monotonic() < deadline and process.poll() is None:
        try:
            return json.loads(path.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            time.sleep(0.01)
    pytest.fail(f"Subprocess did not reach the expected interruption boundary (exit {process.poll()})")


@pytest.mark.parametrize("boundary", ["directory", "owner", "initdb", "process"])
def test_sigterm_during_early_provisioning_unwinds_owned_resources(boundary, tmp_path):
    ready, release = tmp_path / "ready", tmp_path / "release"
    with subprocess.Popen(
        [sys.executable, "-c", EARLY_PROBE, boundary, str(ready), str(release)],
        cwd=BACKEND, env=child_environment(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    ) as process:
        try:
            name, _ = _read_barrier(ready, process)
            process.terminate()
            release.touch()
            _, diagnostic = process.communicate(timeout=20)
            assert process.returncode == 128 + signal.SIGTERM, diagnostic
            assert not Path(name).exists()
        finally:
            release.touch()
            if process.poll() is None:
                process.terminate()
                process.communicate(timeout=20)


def test_sigkill_before_process_record_requires_independent_ownership_evidence(tmp_path):
    ready, release = tmp_path / "ready", tmp_path / "release"
    with subprocess.Popen(
        [sys.executable, "-c", EARLY_PROBE, "process", str(ready), str(release)],
        cwd=BACKEND, env=child_environment(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    ) as process:
        try:
            name, pid = _read_barrier(ready, process)
            run = Path(name)
            # The test supervisor observed the Popen PID itself, before allowing the kill.
            identity = pg._process_identity(pid, run)
            assert identity
            process.kill()
            process.communicate(timeout=10)
            assert (run.name, "unverified") in pg.runs()
            with pytest.raises(pg.VerificationError, match="incomplete"):
                pg.recover(run.name)
            assert pg._process_identity(pid, run) == identity
            assert run.is_dir()
            # Establish a record only from the independently observed launch in this test.
            pg._persist_record(run / "process.json", {"run_id": run.name, "pid": pid, "identity": identity})
            pg.recover(run.name)
            assert not run.exists()
        finally:
            release.touch()
            if process.poll() is None:
                process.terminate()
                process.communicate(timeout=20)


TIMEOUT_PROBE = """
import json, runpy, sys, time
from pathlib import Path
from scripts import smoke_breakdown

ready_file = Path(sys.argv[1])
seed = smoke_breakdown._seed
def stop_after_seed(database, token):
    seed(database, token)
    with database.db_session() as conn:
        socket_directory = conn.info.host
    ready_file.write_text(json.dumps(Path(socket_directory).parent.name))
    time.sleep(60)

smoke_breakdown._seed = stop_after_seed
sys.argv[:] = ["scripts/verify_postgres.py", "smoke-breakdown", "--fake"]
runpy.run_path(sys.argv[0], run_name="__main__")
"""


def test_automated_timeout_and_ambient_safe_recovery_use_real_cli(tmp_path):
    with pg.Cluster().running() as neighbor, neighbor.database() as sentinel:
        _seed_sentinel(sentinel)
        ready = tmp_path / "ready"
        with subprocess.Popen(
            [sys.executable, "-c", TIMEOUT_PROBE, str(ready)],
            cwd=BACKEND, env=child_environment(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        ) as process:
            try:
                run_id = _read_barrier(ready, process)
                with pytest.raises(subprocess.TimeoutExpired):
                    process.communicate(timeout=0.25)
                process.kill()
                process.communicate(timeout=10)
                assert (run_id, "inactive") in pg.runs()
                environment = {**child_environment(), "PGHOSTADDR": "192.0.2.10", "PGSERVICE": "ignored"}
                result = subprocess.run(
                    [sys.executable, str(RUNNER), "recover", run_id], cwd=BACKEND,
                    env=environment, check=True, capture_output=True, text=True, timeout=20,
                )
                assert "Recovered" in result.stdout
                assert all(other != run_id for other, _ in pg.runs())
                _assert_sentinel(sentinel)
            finally:
                if process.poll() is None:
                    process.terminate()
                    process.communicate(timeout=20)


def test_target_and_driver_diagnostics_redact_private_metadata(monkeypatch):
    with pg.Cluster().running() as cluster, cluster.database() as target:
        for secret in ("postgresql://", "pgpass", target.record_path.stem, str(target.record_path.parent)):
            assert secret not in repr(target)
            assert secret not in repr(target.database_url)

        def raise_driver_error(conninfo, **kwargs):
            raise psycopg.OperationalError(f"{conninfo} password=example-secret")

        with monkeypatch.context() as scope:
            scope.setattr(psycopg, "connect", raise_driver_error)
            with pytest.raises(psycopg.OperationalError) as error:
                target.connect()
        assert error.value.__suppress_context__
        assert "postgresql://" not in str(error.value)
        assert "example-secret" not in str(error.value)


@pytest.mark.parametrize("script, args", [
    (RUNNER, ["smoke-breakdown", "--fake"]),
    (BACKEND / "scripts" / "smoke_breakdown.py", ["--fake"]),
    (RUNNER, ["recover"]),
])
def test_cli_does_not_echo_connection_arguments(script, args):
    result = subprocess.run(
        [sys.executable, str(script), *args, SYNTHETIC_APPLICATION_URL, "--unexpected"],
        cwd=BACKEND, env=child_environment(), capture_output=True, text=True, timeout=15,
    )
    assert result.returncode == 2
    assert "Use --help" in result.stderr
    assert "example-secret" not in result.stdout + result.stderr
