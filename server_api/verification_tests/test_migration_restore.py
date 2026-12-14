"""Synthetic, in-memory rehearsal. Never accept a target URL or an external archive."""

import os
from pathlib import Path
import subprocess

import pytest

from app.migrations import run
from app.migrations.inspection import catalog
from scripts.verification_postgres import (
    Cluster, VerificationError, _postgres_binaries, require_connection_environment, validate_target,
)

FIXTURES = Path(__file__).parents[1] / "tests" / "fixtures" / "migrations"


def transfer(record, *, archive=None):
    require_connection_environment()
    binaries = _postgres_binaries()
    target = validate_target(record)
    if archive is None:
        args = [binaries / "pg_dump", "--format=custom", "--table=public.*"]
    else:
        with target.connect() as db:
            if db.execute("SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace").fetchone():
                raise VerificationError("Restore requires an empty disposable database.")
        args = [binaries / "pg_restore", "--single-transaction", "--exit-on-error"]
    try:
        return subprocess.run(
            [*args, "--no-owner", "--no-privileges", "--no-password", "--dbname", target.database_url],
            input=archive, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            check=True, timeout=30, env={"PATH": os.defpath, "LC_ALL": "C"},
        ).stdout
    except (OSError, subprocess.SubprocessError):
        raise VerificationError("Disposable backup or restore failed.") from None


def snapshot(target):
    with target.connect() as db:
        data = {name: db.execute(f"SELECT * FROM public.{name} ORDER BY 1,2").fetchall()
                for name in (*catalog(db), "sentinel")}
        # log_cnt is internal WAL bookkeeping, not part of nextval semantics.
        data["users_id_seq"] = db.execute(
            "SELECT last_value,is_called FROM public.users_id_seq"
        ).fetchone()
        return data


@pytest.mark.parametrize("versioned", [False, True])
def test_restore(versioned):
    with Cluster().running() as cluster:
        with cluster.database() as source:
            with source.connect() as db:
                db.execute((FIXTURES / "four.sql").read_text())
                db.execute((FIXTURES / "seven.sql").read_text())
                db.execute("""
                    CREATE TABLE sentinel AS SELECT 1 AS id, 'preserve' AS value;
                    INSERT INTO users VALUES(DEFAULT,'Owner','user@example.test','hash','2026');
                    INSERT INTO sessions VALUES('digest',1,'2026','2099');
                    INSERT INTO tasks(id,user_id,title,created_at,updated_at)
                      VALUES('t',1,'Task','2026','2026');
                    INSERT INTO subtasks VALUES ('s','t','Step',45,4,'2026');
                    INSERT INTO schedules VALUES
                      ('b',1,'Block','2026-12-14','09:30','10:30','Personal','Manual','2026');
                    INSERT INTO auth_rate_limits VALUES
                      ('login_ip',repeat('a',64),60,now(),now()+interval '1 minute',3);
                    UPDATE auth_rate_limit_capacity SET active_rows=1
                """)
            if versioned:
                run(source.connect, "upgrade")
            before = snapshot(source)
            archive = transfer(source.record_path)
        with cluster.database() as destination:
            assert source.record_path != destination.record_path
            transfer(destination.record_path, archive=archive)
            assert snapshot(destination) == before
            run(destination.connect, "upgrade")
            run(destination.connect, "check")
            after = snapshot(destination)
            for name, data in before.items():
                if not versioned and name == "schedules":
                    saved = after[name]
                    assert [
                        {key: value for key, value in row.items() if key != "task_id"}
                        for row in saved
                    ] == data
                    assert all(row["task_id"] is None for row in saved)
                else:
                    assert after[name] == data
            with destination.connect() as db:
                assert db.execute("""
                    INSERT INTO users VALUES(DEFAULT,'Next','next@example.test','hash','2026')
                    RETURNING id
                """).fetchone()["id"] == 2
            with pytest.raises(VerificationError, match="empty"):
                transfer(destination.record_path, archive=archive)


@pytest.mark.parametrize("archive", [None, b"untrusted"])
def test_transfer_rejects_overrides_and_unverified_records(monkeypatch, tmp_path, archive):
    record = tmp_path / "unverified.json"
    with pytest.raises(VerificationError):
        transfer(record, archive=archive)
    monkeypatch.setenv("PGHOST", "private-marker.invalid")
    with pytest.raises(VerificationError, match="Ambient PG"):
        transfer(record, archive=archive)
