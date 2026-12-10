"""Fresh imports and lifespan with deterministic settings and no network."""

import os
from pathlib import Path
import subprocess
import sys

import pytest


@pytest.mark.parametrize("key", ["", "synthetic-key-not-a-credential"])
def test_fresh_application_startup_with_and_without_key(tmp_path, key):
    code = '''
import os
import sys
from unittest.mock import patch
from fastapi.testclient import TestClient
from pydantic import SecretStr

with patch.dict(os.environ, {}, clear=True), patch(
    "pydantic_settings.sources.DotEnvSettingsSource._read_env_files", return_value={}
):
    from app.config import settings
settings.database_path = sys.argv[1]
settings.gemini_api_key = SecretStr(sys.argv[2])

with patch("google.genai.Client", side_effect=AssertionError("Startup must not construct SDK client")):
    from app.main import app
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert client.get("/").status_code == 200
        assert client.get("/api/auth/me").status_code == 401
        assert "/api/captures/extract" in client.get("/openapi.json").json()["paths"]
        assert "/api/captures/extract-file" in client.get("/openapi.json").json()["paths"]
print("startup verified")
'''
    result = subprocess.run(
        [sys.executable, "-c", code, str(tmp_path / "startup.sqlite3"), key],
        cwd=Path(__file__).resolve().parents[1], env={"PATH": os.defpath},
        text=True, capture_output=True, timeout=30,
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "startup verified"


def test_smoke_script_requires_opt_in():
    backend = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [sys.executable, str(backend / "scripts/smoke_ai.py")],
        env={"PATH": os.defpath}, text=True, capture_output=True, timeout=10,
    )
    assert result.returncode == 2
    assert "No request was made" in result.stderr
