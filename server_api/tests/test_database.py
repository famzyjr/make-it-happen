"""Exercise the schema through real PostgreSQL connections and application startup."""

from datetime import timedelta
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient

from app import database
from app.security import hash_password, hash_session_token, to_iso, utcnow

NOW = "2026-12-08T09:00:00+00:00"

# Frozen pre-BE-02 schema: do not derive the upgrade fixture from current SCHEMA.
AUTH_SCHEMA = """
CREATE TABLE users (
    id BIGINT PRIMARY KEY, name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, user_id BIGINT NOT NULL, created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_sessions_user_id ON sessions (user_id);
CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);
"""


def insert(db, table, values):
    # Identifiers come exclusively from test constants; all values are bound.
    db.execute(
        f"INSERT INTO {table} ({', '.join(values)}) "
        f"VALUES ({', '.join('%s' for _ in values)})",
        tuple(values.values()),
    )
    return values["id"]


def task(db, owner, **overrides):
    values = dict(id=str(uuid4()), user_id=owner, title="Prepare showcase",
                  created_at=NOW, updated_at=NOW)
    values.update(overrides)
    return insert(db, "tasks", values)


def step(db, parent, **overrides):
    values = dict(id=str(uuid4()), task_id=parent, title="Draft outline", position=0)
    values.update(overrides)
    return insert(db, "subtasks", values)


def expect_db_error(db, call, *args, error=psycopg.Error, **kwargs):
    """Run a failing statement inside a savepoint so the outer transaction survives."""
    with pytest.raises(error):
        with db.transaction():
            call(*args, **kwargs)


def rows(values):
    return [tuple(row.values()) for row in values]


def snapshot(db):
    return {table: rows(db.execute(f"SELECT * FROM {table} ORDER BY 1"))
            for table in ("users", "sessions")}


def schema(db):
    return rows(db.execute(
        """
        SELECT table_name, column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name IN ('users', 'sessions')
        ORDER BY table_name, ordinal_position
        """
    ))


def test_fresh_startup_twice(database_url, test_app):
    for _ in range(2):
        with TestClient(test_app) as client:
            assert client.get("/health").status_code == 200
        with database.db_session() as db:
            tables = {
                row["table_name"]
                for row in db.execute(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'public'"
                )
            }
            assert {
                "users", "sessions", "tasks", "subtasks",
                "auth_rate_limits", "auth_rate_limit_capacity",
            } <= tables
            foreign_keys = db.execute(
                "SELECT count(*) AS count FROM information_schema.table_constraints "
                "WHERE constraint_type = 'FOREIGN KEY' AND table_schema = 'public'"
            ).fetchone()["count"]
            assert foreign_keys >= 3
            index = db.execute(
                "SELECT indexdef FROM pg_indexes WHERE indexname = 'idx_tasks_user_created_id'"
            ).fetchone()["indexdef"]
            assert "(user_id, created_at, id)" in index
            unique_defs = [
                row["indexdef"]
                for row in db.execute(
                    "SELECT indexdef FROM pg_indexes WHERE tablename = 'subtasks'"
                )
            ]
            assert any(
                "UNIQUE" in definition and "task_id" in definition and "position" in definition
                for definition in unique_defs
            )
            limiter_index = db.execute(
                "SELECT indexdef FROM pg_indexes WHERE indexname = 'idx_auth_rate_limits_expires_at'"
            ).fetchone()["indexdef"]
            assert "(expires_at)" in limiter_index


def test_auth_upgrade_and_session_usable_twice(database_url, test_app):
    token = "synthetic-existing-bearer"
    password = "Synthetic-password-123!"
    with database.db_session() as db:
        for statement in (part.strip() for part in AUTH_SCHEMA.split(";")):
            if statement:
                db.execute(statement)
        db.execute(
            "INSERT INTO users VALUES (%s, %s, %s, %s, %s)",
            (7, "Existing User", "existing@example.test", hash_password(password), NOW),
        )
        db.execute(
            "INSERT INTO sessions VALUES (%s, %s, %s, %s)",
            (hash_session_token(token), 7, NOW, to_iso(utcnow() + timedelta(days=1))),
        )
    with database.db_session() as db:
        before = snapshot(db)
        schema_before = schema(db)
    for _ in range(2):
        with TestClient(test_app, client=("198.51.100.20", 12345)) as client:
            response = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
            assert response.status_code == 200
            assert response.json() == dict(id=7, name="Existing User", email="existing@example.test", created_at=NOW)
        with database.db_session() as db:
            assert snapshot(db) == before
            assert schema(db) == schema_before
            assert db.execute("SELECT count(*) AS count FROM tasks").fetchone()["count"] == 0
    with TestClient(test_app, client=("198.51.100.20", 12345)) as client:
        response = client.post("/api/auth/login", json={"email": "existing@example.test", "password": password})
        assert response.status_code == 200
        headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
        assert client.get("/api/auth/me", headers=headers).json()["id"] == 7
        assert client.post("/api/auth/logout", headers=headers).status_code == 204
        assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_defaults_and_optional_fields(db, user_id):
    parent = task(db, user_id)
    row = db.execute("SELECT * FROM tasks WHERE id = %s", (parent,)).fetchone()
    assert (row["description"], row["category"], row["priority"], row["status"]) == ("", "personal", "medium", "pending")
    assert row["due_date"] is row["estimated_minutes"] is row["completed_at"] is None
    child = step(db, parent)
    row = db.execute("SELECT * FROM subtasks WHERE id = %s", (child,)).fetchone()
    assert row["estimated_minutes"] is row["completed_at"] is None
    dated = task(db, user_id, due_date="2026-12-10", completed_at=NOW)
    assert db.execute("SELECT due_date FROM tasks WHERE id = %s", (dated,)).fetchone()["due_date"] == "2026-12-10"


@pytest.mark.parametrize("field,values", [
    ("category", ["personal", "education", "work", "project", "other"]),
    ("priority", ["low", "medium", "high"]),
    ("status", ["pending", "in_progress", "completed"]),
])
def test_enums(db, user_id, field, values):
    for value in values:
        task(db, user_id, **{field: value})
    for value in ("invalid", "", None):
        expect_db_error(db, task, db, user_id, error=psycopg.IntegrityError, **{field: value})


@pytest.mark.parametrize("table", ["tasks", "subtasks"])
@pytest.mark.parametrize("estimate", [None, 1, 15, 1440, 0, -1, 1441, "unknown"])
def test_estimates(db, user_id, table, estimate):
    parent = task(db, user_id)
    factory, owner = (task, user_id) if table == "tasks" else (step, parent)
    if estimate in (None, 1, 15, 1440):
        identity = factory(db, owner, estimated_minutes=estimate)
        assert db.execute(
            f"SELECT estimated_minutes FROM {table} WHERE id = %s", (identity,)
        ).fetchone()["estimated_minutes"] == estimate
    else:
        expect_db_error(db, factory, db, owner, error=psycopg.Error, estimated_minutes=estimate)


@pytest.mark.parametrize("table", ["tasks", "subtasks"])
@pytest.mark.parametrize("title", [None, "", "a", " padded", "padded ", "x" * 101])
def test_invalid_titles(db, user_id, table, title):
    parent = task(db, user_id)
    expect_db_error(
        db,
        task if table == "tasks" else step,
        db,
        user_id if table == "tasks" else parent,
        error=psycopg.IntegrityError,
        title=title,
    )


def test_required_fields_and_boundaries(db, user_id):
    for title in ("ab", "x" * 100):
        step(db, task(db, user_id, title=title, description="x" * 500), title=title)
    for field in ("id", "user_id", "created_at", "updated_at", "description"):
        expect_db_error(db, task, db, user_id, error=psycopg.IntegrityError, **{field: None})
    expect_db_error(db, task, db, user_id, error=psycopg.IntegrityError, description="x" * 501)
    parent = task(db, user_id)
    for field in ("id", "task_id", "position"):
        expect_db_error(db, step, db, parent, error=psycopg.IntegrityError, **{field: None})
    expect_db_error(db, step, db, parent, error=psycopg.Error, position="unknown")
    expect_db_error(db, task, db, user_id, error=psycopg.IntegrityError, id=parent)
    child = step(db, parent)
    expect_db_error(
        db, step, db, parent, error=psycopg.IntegrityError, id=child, position=1
    )


def test_foreign_keys_ordering_and_cascade(db, user_id):
    expect_db_error(db, task, db, 99999, error=psycopg.IntegrityError)
    expect_db_error(db, step, db, str(uuid4()), error=psycopg.IntegrityError)
    parent, other = task(db, user_id), task(db, user_id)
    for position in (4, 0, 2):
        step(db, parent, position=position)
    expect_db_error(db, step, db, parent, error=psycopg.IntegrityError, position=2)
    survivor = step(db, other, position=2)
    assert [
        row["position"]
        for row in db.execute(
            "SELECT position FROM subtasks WHERE task_id = %s ORDER BY position", (parent,)
        )
    ] == [0, 2, 4]
    db.execute("DELETE FROM tasks WHERE id = %s", (parent,))
    assert db.execute("SELECT id FROM subtasks WHERE task_id = %s", (parent,)).fetchall() == []
    remaining = db.execute("SELECT id FROM subtasks").fetchall()
    assert [row["id"] for row in remaining] == [survivor]


def test_commits_reinitialization_and_atomic_rollback(initialized_database):
    with database.db_session() as db:
        owner = db.execute(
            "INSERT INTO users (name, email, password_hash, created_at) "
            "VALUES (%s, %s, %s, %s) RETURNING id",
            ("Tester", "tester@example.test", "synthetic", NOW),
        ).fetchone()["id"]
        saved = task(db, owner)
        child = step(db, saved)
    database.init_db()
    with pytest.raises(psycopg.IntegrityError):
        with database.db_session() as db:
            failed = task(db, owner)
            step(db, failed)
            step(db, failed)  # Duplicate position rolls back parent AND first child.
    with database.db_session() as db:
        assert [row["id"] for row in db.execute("SELECT id FROM tasks")] == [saved]
        assert [row["id"] for row in db.execute("SELECT id FROM subtasks")] == [child]
    with pytest.raises(RuntimeError):
        with database.db_session() as db:
            db.execute("UPDATE tasks SET title = %s WHERE id = %s", ("Changed title", saved))
            raise RuntimeError("abort")
    with database.db_session() as db:
        assert db.execute("SELECT title FROM tasks WHERE id = %s", (saved,)).fetchone()["title"] == "Prepare showcase"


def test_owner_scoped_stable_order(db, user_id):
    other_owner = db.execute(
        "INSERT INTO users (name, email, password_hash, created_at) "
        "VALUES (%s, %s, %s, %s) RETURNING id",
        ("Other", "other@example.test", "synthetic", NOW),
    ).fetchone()["id"]
    tied = sorted([task(db, user_id), task(db, user_id)])
    newest = task(db, user_id, created_at="2026-12-09T09:00:00+00:00")
    task(db, other_owner)
    assert [
        row["id"]
        for row in db.execute(
            "SELECT id FROM tasks WHERE user_id = %s ORDER BY created_at DESC, id",
            (user_id,),
        )
    ] == [newest, *tied]
