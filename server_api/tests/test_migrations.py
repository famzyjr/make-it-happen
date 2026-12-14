"""All connections come from the per-case verified target."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from app import database, migrations
from app.migrations import runner
from app.migrations.inspection import catalog
from scripts import migrate

FIXTURES = Path(__file__).parent / "fixtures" / "migrations"


def run(command="upgrade"):
    return migrations.run(database.connect, command)


def rows(db):
    return {name: db.execute(f"SELECT * FROM public.{name} ORDER BY 1,2").fetchall()
            for name in catalog(db)}


@pytest.mark.parametrize("variant", ["auth", "four", "five", "seven", "four+five", "four+seven",
                                     "auth+five", "auth+seven"])
def test_preserve_and_replay(variant, unmigrated_app):
    with database.db_session() as db:
        for fixture in variant.split("+"):
            db.execute((FIXTURES / (fixture + ".sql")).read_text())
        db.execute("""
            CREATE TABLE sentinel AS SELECT 'keep' AS value;
            INSERT INTO users VALUES(17,'Test','test@example.test','hash','2026');
            INSERT INTO sessions VALUES('digest',17,'2026','2099');
        """)
        tables = catalog(db)
        if "tasks" in tables:
            db.execute("""
                INSERT INTO tasks(id,user_id,title,created_at,updated_at)
                  VALUES('t',17,'Task','2026','2026');
                INSERT INTO subtasks VALUES ('s','t','Step',45,4,'2026');
            """)
        if "schedules" in tables:
            db.execute("""INSERT INTO schedules(id,user_id,title,date,start_time,end_time,created_at)
                          VALUES ('b',17,'Block','2026-12-14','09:30','10:30','2026')""")
        if "auth_rate_limits" in tables:
            db.execute("""
                INSERT INTO auth_rate_limits VALUES
                  ('login_ip', repeat('a',64),60,now(),now()+interval '1 minute',3),
                  ('login_email',repeat('b',64),60,now()-interval '2 days',now()-interval '1 day',2);
                UPDATE auth_rate_limit_capacity SET active_rows=2
            """)
        before = rows(db)
    assert "version=0" in run("status")
    with pytest.raises(migrations.MigrationError):
        run("check")
    with database.db_session() as db:
        assert catalog(db) == tables and rows(db) == before
    run()
    run("check")
    with database.db_session() as db:
        after = rows(db)
        for name, data in before.items():
            if name == "schedules":
                saved = after[name]
                assert [
                    {key: value for key, value in row.items() if key != "task_id"}
                    for row in saved
                ] == data
                assert all(row["task_id"] is None for row in saved)
            else:
                assert after[name] == data
        assert db.execute("SELECT value FROM sentinel").fetchone()["value"] == "keep"
        assert [r["method"] for r in after["schema_migrations"]] == [
            "adopted", "adopted" if "seven" in variant else "executed", "executed"]
    run()
    with database.db_session() as db:
        assert rows(db) == after
    with TestClient(unmigrated_app, client=("198.51.100.20", 12345)) as client:
        response = client.post("/api/auth/register", json={
            "email": "second@example.test", "name": "Another User", "password": "SyntheticPass9"})
        assert response.status_code == 201
    with database.db_session() as db:
        assert db.execute("SELECT max(id) AS id FROM users").fetchone()["id"] == 18


def test_concurrent_fresh():
    barrier = Barrier(4)

    def upgrade(_):
        barrier.wait(timeout=10)
        return run()

    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(upgrade, range(4)))
    assert sum("upgraded" in result for result in results) == 1
    run("check")


def test_rollback(monkeypatch):
    with database.db_session() as db:
        db.execute((FIXTURES / "four.sql").read_text())
        db.execute("INSERT INTO users VALUES(17,'Test','test@example.test','hash','2026')")
        original = catalog(db), rows(db)
    files = runner.scripts()
    monkeypatch.setattr(runner, "scripts", lambda: [files[0], files[1]+"SELECT 1/0;"])
    with pytest.raises(migrations.MigrationError, match="migration or verification"):
        run()
    with database.db_session() as db:
        assert (catalog(db), rows(db)) == original
        assert db.execute("SELECT last_value,is_called FROM users_id_seq").fetchone() == {
            "last_value": 1, "is_called": False}


def test_ahead_sequence():
    with database.db_session() as db:
        db.execute((FIXTURES / "five.sql").read_text())
        db.execute("ALTER SEQUENCE users_id_seq RESTART WITH 901")
    run()
    with database.db_session() as db:
        assert db.execute("SELECT nextval('users_id_seq') AS id").fetchone()["id"] == 901


@pytest.mark.parametrize("change", [
    "DELETE FROM schema_migrations WHERE version=1",
    "UPDATE schema_migrations SET version=4 WHERE version=3",
    "UPDATE schema_migrations SET checksum=repeat('a',64)",
    "ALTER TABLE schema_migrations DROP CONSTRAINT schema_migrations_pkey",
    "ALTER TABLE tasks ALTER COLUMN status SET DEFAULT 'completed'",
    "ALTER TABLE subtasks DROP CONSTRAINT subtasks_task_id_position_key",
    "ALTER TABLE sessions DROP CONSTRAINT sessions_user_id_fkey",
    "DROP INDEX idx_sessions_expires_at; CREATE INDEX idx_sessions_expires_at ON sessions(created_at)",
    "ALTER TABLE tasks ALTER COLUMN title DROP NOT NULL",
    "ALTER TABLE users ALTER COLUMN id DROP IDENTITY",
    "ALTER TABLE schedules ALTER COLUMN date TYPE varchar",
    "ALTER TABLE auth_rate_limits DROP CONSTRAINT auth_rate_limits_attempts_check",
    "UPDATE auth_rate_limit_capacity SET active_rows=1",
    "DELETE FROM auth_rate_limit_capacity",
    "CREATE TRIGGER custom BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION suppress_redundant_updates_trigger()",
])
def test_refuse_drift(initialized_database, change):
    with database.db_session() as db:
        db.execute(change)
        before = catalog(db), rows(db)
    for command in ("status", "check", "upgrade"):
        with pytest.raises(migrations.MigrationError):
            run(command)
    with database.db_session() as db:
        assert (catalog(db), rows(db)) == before


@pytest.mark.parametrize("change", ["CREATE TABLE users(id bigint)", "CREATE TABLE unknown(x int)",
                                    "CREATE TABLE tasks(title text)"])
def test_no_silent_adoption(change):
    with database.db_session() as db:
        db.execute(change)
    with pytest.raises(migrations.MigrationError):
        run()
    with database.db_session() as db:
        assert db.execute("SELECT to_regclass('schema_migrations') AS ledger").fetchone()["ledger"] is None


def test_refuse_startup_before_cleanup(test_settings, monkeypatch, request):
    calls = []
    monkeypatch.setattr(database, "cleanup_expired_rows", lambda: calls.append(True))
    app = request.getfixturevalue("unmigrated_app")
    with pytest.raises(RuntimeError, match="Could not initialize"), TestClient(app):
        pytest.fail("startup accepted an empty database")
    assert not calls
    with database.db_session() as db:
        assert not catalog(db)


def test_cli(verification_target, monkeypatch, capsys):
    monkeypatch.setenv("MIGRATION_DATABASE_URL", verification_target.database_url)
    for command, expected in [("status", 0), ("check", 1), ("upgrade", 0), ("check", 0)]:
        monkeypatch.setattr("sys.argv", ["migrate", command])
        assert migrate.main() == expected
    monkeypatch.setenv("MIGRATION_DATABASE_URL", "postgresql://secret:private@")
    assert migrate.main() == 1
    output = capsys.readouterr()
    assert "private" not in output.err and "secret" not in output.err


@pytest.mark.parametrize("action", ["delete", "modify", "duplicate"])
def test_file_integrity(tmp_path, action, monkeypatch):
    for path in runner.DIRECTORY.glob("*.sql"):
        (tmp_path / path.name).write_bytes(path.read_bytes())
    file = next(tmp_path.glob("0001*.sql"))
    if action == "delete":
        file.unlink()
    elif action == "modify":
        file.write_text("SELECT 1")
    else:
        (tmp_path / "0001_duplicate.sql").write_bytes(file.read_bytes())
    monkeypatch.setattr(runner, "DIRECTORY", tmp_path)
    with pytest.raises(migrations.MigrationError):
        run()


def test_tracked_v2_populated_upgrade_preserves_tasks_and_blocks():
    with database.db_session() as db:
        db.execute((FIXTURES / "seven.sql").read_text())
        db.execute(runner.CREATE_LEDGER)
        for index in (1, 2):
            db.execute(
                "INSERT INTO schema_migrations (version,name,checksum,method) VALUES (%s,%s,%s,'executed')",
                (index, *runner.MANIFEST[index - 1]),
            )
        db.execute("INSERT INTO users VALUES(17,'Test','test@example.test','hash','2026')")
        db.execute("""
            INSERT INTO tasks(id,user_id,title,created_at,updated_at)
            VALUES('task-v2',17,'Keep task','2026','2026');
            INSERT INTO subtasks VALUES('step-v2','task-v2','Keep step',NULL,0,NULL);
            INSERT INTO schedules(id,user_id,title,date,start_time,end_time,created_at)
            VALUES('block-v2',17,'Keep block','2026-12-14','09:30','10:30','2026')
        """)

    assert "version=2" in run("status")
    run()
    run("check")
    with database.db_session() as db:
        assert db.execute("SELECT title FROM tasks WHERE id='task-v2'").fetchone()["title"] == "Keep task"
        assert db.execute("SELECT title FROM subtasks WHERE id='step-v2'").fetchone()["title"] == "Keep step"
        block = db.execute("SELECT title,date,start_time,end_time,task_id FROM schedules WHERE id='block-v2'").fetchone()
        assert block == {
            "title": "Keep block", "date": "2026-12-14", "start_time": "09:30",
            "end_time": "10:30", "task_id": None,
        }
        assert [row["version"] for row in db.execute(
            "SELECT version FROM schema_migrations ORDER BY version"
        )] == [1, 2, 3]


def test_tracked_business_upgrade(unmigrated_app):
    with database.db_session() as db:
        db.execute((FIXTURES / "five.sql").read_text())
        db.execute(runner.CREATE_LEDGER)
        db.execute("""
            INSERT INTO schema_migrations (version,name,checksum,method)
            VALUES (1,%s,%s,'executed')
        """, runner.MANIFEST[0])
    assert "version=1" in run("status")
    with pytest.raises(RuntimeError, match="Could not initialize"), TestClient(unmigrated_app):
        pytest.fail("startup accepted a pending migration")
    run()
    run("check")
    with database.db_session() as db:
        assert [r["method"] for r in rows(db)["schema_migrations"]] == [
            "executed", "executed", "executed"
        ]


def test_lock_timeout_leaves_empty_database():
    with database.db_session() as owner:
        owner.execute("SELECT pg_advisory_xact_lock(1835627057, 1)")
        with pytest.raises(migrations.MigrationError, match="lock timeout"):
            run()
        assert not catalog(owner)


def test_incompatible_startup_sanitized(initialized_database, unmigrated_app, caplog):
    with database.db_session() as db:
        db.execute("ALTER TABLE tasks ADD COLUMN private_marker text")
        db.execute("INSERT INTO users VALUES(1,'User','private@example.test','hash','2026')")
        db.execute("INSERT INTO sessions VALUES('secret-digest',1,'2000','2001')")
    with pytest.raises(RuntimeError) as error, TestClient(unmigrated_app):
        pytest.fail("startup accepted schema drift")
    assert "private_marker" not in str(error.value) + caplog.text
    with database.db_session() as db:
        assert db.execute("SELECT token_hash FROM sessions").fetchone()["token_hash"] == "secret-digest"


def test_driver_error_redacted(monkeypatch, capsys, verification_target):
    def fail(*args, **kwargs):
        raise RuntimeError("private-driver-marker")

    monkeypatch.setenv("MIGRATION_DATABASE_URL", verification_target.database_url)
    monkeypatch.setattr("sys.argv", ["migrate", "upgrade"])
    with monkeypatch.context() as scope:
        scope.setattr(migrate.psycopg, "connect", fail)
        assert migrate.main() == 1
    output = capsys.readouterr()
    assert "private-driver-marker" not in output.err + output.out
    assert "verification failed" in output.err


def test_unexpected_search_path():
    def connect():
        db = database.connect()
        db.execute("SET search_path TO pg_catalog, public")
        db.commit()
        return db

    with pytest.raises(migrations.MigrationError, match="sole application schema"):
        migrations.run(connect, "upgrade")
    with database.db_session() as db:
        assert not catalog(db)
