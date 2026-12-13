"""Fresh imports and lifespan with deterministic settings and no network."""

import os
from pathlib import Path
import subprocess
import sys

import pytest


@pytest.mark.parametrize("key", ["", "synthetic-key-not-a-credential"])
def test_fresh_application_startup_with_and_without_key(verification_target, initialized_database, key):
    code = '''
import logging
import os
import sys
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from pydantic import SecretStr
from scripts.verification_postgres import UNBOUND_DATABASE_URL, VerificationError, validate_target

root_logger = logging.getLogger()
host_handler = logging.StreamHandler(sys.stderr)
root_logger.addHandler(host_handler)
root_logger.setLevel(logging.WARNING)

try:
    target = validate_target(Path(sys.argv[1]))
except VerificationError as error:
    raise SystemExit(str(error)) from None
with patch.dict(os.environ, {"DATABASE_URL": UNBOUND_DATABASE_URL}, clear=True), patch(
    "pydantic_settings.sources.DotEnvSettingsSource._read_env_files", return_value={}
):
    from app import database
    from app.config import settings
database.connect = target.connect
settings.database_url = target.database_url
settings.gemini_api_key = SecretStr(sys.argv[2])

with patch("google.genai.Client", side_effect=AssertionError("Startup must not construct SDK client")):
    from app.main import app
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert client.get("/").status_code == 200
        assert client.get("/api/auth/me").status_code == 401
        assert "/api/captures/extract" in client.get("/openapi.json").json()["paths"]
        assert "/api/captures/extract-file" in client.get("/openapi.json").json()["paths"]
assert root_logger.handlers == [host_handler], "Startup replaced the host logging handler"
assert root_logger.level == logging.WARNING, "Startup changed the host root log level"
print("startup verified")
'''
    result = subprocess.run(
        [sys.executable, "-c", code, str(verification_target.record_path), key],
        cwd=Path(__file__).resolve().parents[1], env={"PATH": os.defpath},
        text=True, capture_output=True, timeout=30,
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "startup verified"


def test_uvicorn_logging_keeps_application_and_access_logs():
    code = '''
import logging
from uvicorn import Config

Config("app.main:app", log_config="uvicorn-logging.yaml")
logging.getLogger("app.routers.captures").info("capture outcome=completed latency_ms=1")
logging.getLogger("uvicorn.error").info("Application startup complete.")
logging.getLogger("uvicorn.access").info('%s - "%s %s HTTP/%s" %d',
                                         "127.0.0.1:1234", "GET", "/health", "1.1", 200)
logging.getLogger("httpx2").info("third-party request details")
'''
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=Path(__file__).resolve().parents[1], env={"PATH": os.defpath},
        text=True, capture_output=True, timeout=30,
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.count('GET /health HTTP/1.1') == 1
    assert result.stderr.count("capture outcome=completed latency_ms=1") == 1
    assert result.stderr.count("Application startup complete.") == 1
    assert "third-party request details" not in result.stdout + result.stderr


@pytest.mark.parametrize(
    ("scheme", "diagnostic"),
    [
        ("invalid", "DATABASE_URL must be a PostgreSQL connection string"),
        ("postgresql", "Could not initialize the application database."),
    ],
    ids=["invalid-database-setting", "driver-startup-failure"],
)
def test_startup_database_failure_reports_no_connection_details(scheme, diagnostic):
    code = '''
import asyncio
import os
from unittest.mock import patch

import psycopg
from uvicorn import Config

with patch("pydantic_settings.sources.DotEnvSettingsSource._read_env_files", return_value={}), patch(
    "psycopg.connect", side_effect=psycopg.OperationalError(os.environ["DATABASE_URL"])
):
    config = Config("app.main:app", log_config="uvicorn-logging.yaml", lifespan="on")
    config.load()
    lifespan = config.lifespan_class(config)
    asyncio.run(lifespan.startup())
    raise SystemExit(1 if lifespan.should_exit else 0)
'''
    database_url = f"{scheme}://db-user-marker:db-password-marker@db-host-marker/db-name-marker"
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=Path(__file__).resolve().parents[1],
        env={
            "PATH": os.defpath,
            "DATABASE_URL": database_url,
            "GEMINI_API_KEY": "gemini-key-marker",
        },
        text=True, capture_output=True, timeout=30,
    )
    assert result.returncode == 1
    assert result.stdout == ""
    assert diagnostic in result.stderr
    if scheme == "postgresql":
        assert "Application startup failed. Exiting." in result.stderr
    for secret in ("db-user-marker", "db-password-marker", "db-host-marker",
                   "db-name-marker", "gemini-key-marker"):
        assert secret not in result.stderr


def test_smoke_script_requires_opt_in():
    backend = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [sys.executable, str(backend / "scripts/smoke_ai.py")],
        env={"PATH": os.defpath}, text=True, capture_output=True, timeout=10,
    )
    assert result.returncode == 2
    assert "No request was made" in result.stderr
