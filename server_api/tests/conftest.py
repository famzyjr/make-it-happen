"""Isolated AI-01 harness; no local .env, live keys, network or real database."""

import json
import os
import socket
from datetime import datetime, timezone
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

# Configuration must be deterministic before the assembled application imports.
# Do not even read the developer's .env or environment credentials.
with patch.dict(os.environ, {}, clear=True), patch(
    "pydantic_settings.sources.DotEnvSettingsSource._read_env_files", return_value={}
):
    from app import database
    from app.config import settings
    from app.main import app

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
def api(tmp_path, monkeypatch, fake_provider):
    monkeypatch.setattr(settings, "database_path", str(tmp_path / "isolated.sqlite3"))
    database.init_db()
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
