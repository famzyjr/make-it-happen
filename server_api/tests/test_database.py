"""Exercise the schema through real SQLite connections and application startup."""

import sqlite3
from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import database
from app.security import hash_password, hash_session_token, to_iso, utcnow

NOW = "2026-12-08T09:00:00+00:00"

# Frozen pre-BE-02 schema: do not derive the upgrade fixture from current SCHEMA.
AUTH_SCHEMA = """
CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_sessions_user_id ON sessions (user_id);
CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);
"""


def insert(db, table, values):
    # Identifiers come exclusively from test constants; all values are bound.
    db.execute(
        f"INSERT INTO {table} ({', '.join(values)}) VALUES ({', '.join('?' for _ in values)})",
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


def snapshot(db):
    return {table: [tuple(row) for row in db.execute(f"SELECT * FROM {table}")]
            for table in ("users", "sessions")}


def test_fresh_startup_twice(database_path, test_app):
    for _ in range(2):
        with TestClient(test_app) as client:
            assert client.get("/health").status_code == 200
        with database.db_session() as db:
            tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            assert {"users", "sessions", "tasks", "subtasks"} <= tables
            assert db.execute("PRAGMA foreign_keys").fetchone()[0] == 1
            assert db.execute("PRAGMA foreign_key_check").fetchall() == []
            assert [row[2] for row in db.execute("PRAGMA index_info(idx_tasks_user_created_id)")] == ["user_id", "created_at", "id"]
            unique_indexes = [row[1] for row in db.execute("PRAGMA index_list(subtasks)") if row[2]]
            assert any([r[2] for r in db.execute(f"PRAGMA index_info('{name}')")] == ["task_id", "position"] for name in unique_indexes)


def test_auth_upgrade_and_session_usable_twice(database_path, test_app):
    token = "synthetic-existing-bearer"
    password = "Synthetic-password-123!"
    with sqlite3.connect(database_path) as db:
        db.executescript(AUTH_SCHEMA)
        db.execute("INSERT INTO users VALUES (?, ?, ?, ?, ?)",
                   (7, "Existing User", "existing@example.test", hash_password(password), NOW))
        db.execute("INSERT INTO sessions VALUES (?, ?, ?, ?)",
                   (hash_session_token(token), 7, NOW, to_iso(utcnow() + timedelta(days=1))))
        before = snapshot(db)
        schema_before = db.execute("SELECT name, sql FROM sqlite_master WHERE tbl_name IN ('users', 'sessions') ORDER BY name").fetchall()
    for _ in range(2):
        with TestClient(test_app) as client:
            response = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
            assert response.status_code == 200
            assert response.json() == dict(id=7, name="Existing User", email="existing@example.test", created_at=NOW)
        with database.db_session() as db:
            assert snapshot(db) == before
            assert [tuple(r) for r in db.execute("SELECT name, sql FROM sqlite_master WHERE tbl_name IN ('users', 'sessions') ORDER BY name")] == schema_before
            assert db.execute("SELECT count(*) FROM tasks").fetchone()[0] == 0
    with TestClient(test_app) as client:
        response = client.post("/api/auth/login", json={"email": "existing@example.test", "password": password})
        assert response.status_code == 200
        headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
        assert client.get("/api/auth/me", headers=headers).json()["id"] == 7
        assert client.post("/api/auth/logout", headers=headers).status_code == 204
        assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_defaults_and_optional_fields(db, user_id):
    parent = task(db, user_id)
    row = dict(db.execute("SELECT * FROM tasks WHERE id=?", (parent,)).fetchone())
    assert (row["description"], row["category"], row["priority"], row["status"]) == ("", "personal", "medium", "pending")
    assert row["due_date"] is row["estimated_minutes"] is row["completed_at"] is None
    child = step(db, parent)
    row = db.execute("SELECT * FROM subtasks WHERE id=?", (child,)).fetchone()
    assert row["estimated_minutes"] is row["completed_at"] is None
    dated = task(db, user_id, due_date="2026-12-10", completed_at=NOW)
    assert db.execute("SELECT due_date FROM tasks WHERE id=?", (dated,)).fetchone()[0] == "2026-12-10"


@pytest.mark.parametrize("field,values", [
    ("category", ["personal", "education", "work", "project", "other"]),
    ("priority", ["low", "medium", "high"]),
    ("status", ["pending", "in_progress", "completed"]),
])
def test_enums(db, user_id, field, values):
    for value in values:
        task(db, user_id, **{field: value})
    for value in ("invalid", "", None):
        with pytest.raises(sqlite3.IntegrityError):
            task(db, user_id, **{field: value})


@pytest.mark.parametrize("table", ["tasks", "subtasks"])
@pytest.mark.parametrize("estimate", [None, 1, 15, 1440, 0, -1, 1441, 1.5, "unknown"])
def test_estimates(db, user_id, table, estimate):
    parent = task(db, user_id)
    factory, owner = (task, user_id) if table == "tasks" else (step, parent)
    if estimate in (None, 1, 15, 1440):
        identity = factory(db, owner, estimated_minutes=estimate)
        assert db.execute(f"SELECT estimated_minutes FROM {table} WHERE id=?", (identity,)).fetchone()[0] == estimate
    else:
        with pytest.raises(sqlite3.IntegrityError):
            factory(db, owner, estimated_minutes=estimate)


@pytest.mark.parametrize("table", ["tasks", "subtasks"])
@pytest.mark.parametrize("title", [None, "", "a", " padded", "padded ", "x" * 101])
def test_invalid_titles(db, user_id, table, title):
    parent = task(db, user_id)
    with pytest.raises(sqlite3.IntegrityError):
        (task(db, user_id, title=title) if table == "tasks" else step(db, parent, title=title))


def test_required_fields_and_boundaries(db, user_id):
    for title in ("ab", "x" * 100):
        step(db, task(db, user_id, title=title, description="x" * 500), title=title)
    for field in ("id", "user_id", "created_at", "updated_at", "description"):
        with pytest.raises(sqlite3.IntegrityError):
            task(db, user_id, **{field: None})
    with pytest.raises(sqlite3.IntegrityError):
        task(db, user_id, description="x" * 501)
    parent = task(db, user_id)
    for field in ("id", "task_id", "position"):
        with pytest.raises(sqlite3.IntegrityError):
            step(db, parent, **{field: None})
    for value in (1.5, "unknown"):
        with pytest.raises(sqlite3.IntegrityError):
            step(db, parent, position=value)
    with pytest.raises(sqlite3.IntegrityError):
        task(db, user_id, id=parent)
    child = step(db, parent)
    with pytest.raises(sqlite3.IntegrityError):
        step(db, parent, id=child, position=1)


def test_foreign_keys_ordering_and_cascade(db, user_id):
    with pytest.raises(sqlite3.IntegrityError):
        task(db, 99999)
    with pytest.raises(sqlite3.IntegrityError):
        step(db, str(uuid4()))
    parent, other = task(db, user_id), task(db, user_id)
    for position in (4, 0, 2):
        step(db, parent, position=position)
    with pytest.raises(sqlite3.IntegrityError):
        step(db, parent, position=2)
    survivor = step(db, other, position=2)
    assert [r[0] for r in db.execute("SELECT position FROM subtasks WHERE task_id=? ORDER BY position", (parent,))] == [0, 2, 4]
    db.execute("DELETE FROM tasks WHERE id=?", (parent,))
    assert db.execute("SELECT id FROM subtasks WHERE task_id=?", (parent,)).fetchall() == []
    assert db.execute("SELECT id FROM subtasks").fetchone()[0] == survivor


def test_commits_reinitialization_and_atomic_rollback(initialized_database):
    with database.db_session() as db:
        owner = db.execute("INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
                           ("Tester", "tester@example.test", "synthetic", NOW)).lastrowid
        saved = task(db, owner)
        child = step(db, saved)
    database.init_db()
    with pytest.raises(sqlite3.IntegrityError):
        with database.db_session() as db:
            failed = task(db, owner)
            step(db, failed)
            step(db, failed)  # Duplicate position rolls back parent AND first child.
    with database.db_session() as db:
        assert [r[0] for r in db.execute("SELECT id FROM tasks")] == [saved]
        assert [r[0] for r in db.execute("SELECT id FROM subtasks")] == [child]
    with pytest.raises(RuntimeError):
        with database.db_session() as db:
            db.execute("UPDATE tasks SET title=? WHERE id=?", ("Changed title", saved))
            raise RuntimeError("abort")
    with database.db_session() as db:
        assert db.execute("SELECT title FROM tasks WHERE id=?", (saved,)).fetchone()[0] == "Prepare showcase"


def test_owner_scoped_stable_order(db, user_id):
    other_owner = db.execute(
        "INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
        ("Other", "other@example.test", "synthetic", NOW),
    ).lastrowid
    tied = sorted([task(db, user_id), task(db, user_id)])
    newest = task(db, user_id, created_at="2026-12-09T09:00:00+00:00")
    task(db, other_owner)
    assert [r[0] for r in db.execute(
        "SELECT id FROM tasks WHERE user_id=? ORDER BY created_at DESC, id", (user_id,)
    )] == [newest, *tied]
