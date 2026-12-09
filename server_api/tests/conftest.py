"""Shared schema/AI fixtures: disposable DBs, isolated settings and no live network."""

import json
import os
import socket
from datetime import datetime, timezone
from unittest.mock import patch
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Configuration must be deterministic before the assembled application imports.
# Do not even read the developer's .env or environment credentials.
with patch.dict(os.environ, {}, clear=True), patch(
    "pydantic_settings.sources.DotEnvSettingsSource._read_env_files", return_value={}
):
    from app import database
    from app.config import Settings, settings

from app.ai.extraction import ExtractionService
from app.ai.limits import UsageLimiter
from app.routers.captures import get_extraction_service, get_usage_limiter
from app.security import hash_session_token


class FakeProvider:
    def __init__(self):
        self.raw = json.dumps({"drafts": [], "warnings": []})
        self.error = None
        self.calls = []
        self.on_call = None

    async def generate_json(self, **kwargs):
        self.calls.append(kwargs)
        if self.on_call:
            self.on_call()
        if self.error:
            raise self.error
        return self.raw


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("Network calls are forbidden in automated tests")
    monkeypatch.setattr(socket.socket, "connect", forbidden)
    monkeypatch.setattr(socket, "create_connection", forbidden)


@pytest.fixture
def fake_provider():
    return FakeProvider()


@pytest.fixture
def api(test_app, initialized_database, fake_provider):
    app = test_app
    with database.db_session() as db:
        for user_id in (1, 2):
            db.execute(
                "INSERT INTO users VALUES (?, ?, ?, ?, ?)",
                (user_id, f"Synthetic {user_id}", f"user{user_id}@example.test",
                 "synthetic-unused-hash", "2026-12-01T00:00:00+00:00"),
            )
            db.execute(
                "INSERT INTO sessions VALUES (?, ?, ?, ?)",
                (hash_session_token(f"synthetic-token-{user_id}"), user_id,
                 "2026-12-01T00:00:00+00:00", "2099-01-01T00:00:00+00:00"),
            )
        db.execute(
            "INSERT INTO sessions VALUES (?, ?, ?, ?)",
            (hash_session_token("expired-token"), 1,
             "2000-01-01T00:00:00+00:00", "2000-01-02T00:00:00+00:00"),
        )
    service = ExtractionService(
        fake_provider, clock=lambda: datetime(2026, 12, 8, 12, tzinfo=timezone.utc)
    )
    limiter = UsageLimiter(100, 60, 1000)
    app.dependency_overrides[get_extraction_service] = lambda: service
    app.dependency_overrides[get_usage_limiter] = lambda: limiter
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()
        get_usage_limiter.cache_clear()


@pytest.fixture
def auth():
    return {"Authorization": "Bearer synthetic-token-1"}


@pytest.fixture
def test_settings(tmp_path, monkeypatch):
    """Override every setting for this test, restoring shared settings afterward."""
    with patch.dict(os.environ, {}, clear=True):
        isolated = Settings(
            _env_file=None,
            app_name="server_api",
            environment="test",
            api_prefix="/api",
            cors_origins="http://localhost:5173",
            database_path=str(tmp_path / "test.sqlite3"),
            session_expire_days=7,
        )
    # Explicit values take precedence over environment variables and dotenv files.
    # Patch the shared object so existing database/auth imports see these values.
    for name, value in isolated.model_dump().items():
        monkeypatch.setattr(database.settings, name, value)
    return database.settings


@pytest.fixture
def database_path(test_settings):
    """Return an uninitialized temporary database path."""
    return test_settings.database_file


@pytest.fixture
def test_app(test_settings):
    """Execute production startup/router registration after settings are isolated."""
    # A fresh module avoids reloading or caching app.main with test configuration,
    # which could otherwise change the app seen by unrelated tests.
    spec = spec_from_file_location(
        "app._test_main", Path(database.__file__).with_name("main.py")
    )
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.app


@pytest.fixture
def initialized_database(database_path):
    database.init_db()
    return database_path


@pytest.fixture
def db(initialized_database):
    with database.db_session() as connection:
        yield connection


@pytest.fixture
def user_id(db):
    return db.execute(
        "INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
        ("Schema Tester", "schema@example.test", "synthetic", "2026-12-08T09:00:00+00:00"),
    ).lastrowid


@pytest.fixture
def existing_tasks(api):
    """Seed committed production task records; preserve pending/completed states."""
    from uuid import uuid4
    ids = [str(uuid4()) for _ in range(4)]
    created = "2026-12-01T09:00:00+00:00"
    updated = "2026-12-02T10:00:00+00:00"
    with database.db_session() as db:
        for index, (owner, status, completed) in enumerate([
            (1, "in_progress", None), (2, "completed", updated)
        ]):
            db.execute(
                """INSERT INTO tasks
                (id,user_id,title,description,status,due_date,created_at,updated_at,completed_at)
                VALUES (?,?,?,?,?,?,?,?,?)""",
                (ids[index], owner, "Existing synthetic task", "Keep this description",
                 status, "2026-12-10", created, updated, completed),
            )
            db.execute(
                "INSERT INTO subtasks (id,task_id,title,position,completed_at) VALUES (?,?,?,?,?)",
                (ids[index+2], ids[index], "Existing synthetic step", 0, updated if index == 0 else None),
            )
    return ids
