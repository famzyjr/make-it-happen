"""Disposable databases and deterministic settings shared by backend tests."""

from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pytest

from app import database
from app.config import Settings


@pytest.fixture
def test_settings(tmp_path, monkeypatch):
    """Override every setting for this test, restoring shared settings afterward."""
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
