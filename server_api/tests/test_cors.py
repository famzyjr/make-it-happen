"""Check deployment-style settings against the assembled middleware."""

import pytest
from fastapi.testclient import TestClient

from app.ai.limits import UsageLimiter
from app.config import Settings
from app.routers.captures import get_usage_limiter
from test_image_extraction import picture

LOCAL = "http://localhost:5173"
PRODUCTION = "https://showcase.example.test"
ME = "/api/auth/me"


@pytest.fixture
def configure_origins(test_settings, monkeypatch):
    def configure(value):
        monkeypatch.setenv("CORS_ORIGINS", value)
        monkeypatch.setattr(test_settings, "cors_origins", Settings(_env_file=None).cors_origins)
    return configure


@pytest.fixture
def configured_origins(configure_origins):
    configure_origins(f" {LOCAL}/, {PRODUCTION}/ ")


@pytest.fixture
def cors_client(configured_origins, test_app):
    with TestClient(test_app) as client:
        yield client


def preflight(client, origin, method, path, headers="authorization, content-type"):
    return client.options(path, headers={
        "Origin": origin,
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": headers,
    })


@pytest.mark.parametrize("origin", [LOCAL, PRODUCTION])
def test_configured_origins_receive_cors_headers_on_protected_errors(cors_client, origin):
    response = cors_client.get(ME, headers={"Origin": origin})
    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"
    assert response.headers["vary"] == "Origin"
    assert response.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("origin", [
    "https://unlisted.example.test",
    "https://showcase.example.test.attacker.example",
    "https://other.showcase.example.test",
    "http://showcase.example.test",
    "https://showcase.example.test:8443",
    "http://localhost:5174",
    "null",
])
def test_unlisted_origins_have_no_allow_origin(cors_client, origin):
    actual = cors_client.get(ME, headers={"Origin": origin})
    assert actual.status_code == 401
    assert "access-control-allow-origin" not in actual.headers
    denied = preflight(cors_client, origin, "GET", ME)
    assert denied.status_code == 400
    assert "access-control-allow-origin" not in denied.headers


@pytest.mark.parametrize(("method", "path", "headers"), [
    ("GET", ME, "authorization"),
    ("POST", "/api/auth/register", "content-type"),
    ("POST", "/api/tasks", "authorization, content-type"),
    ("PATCH", "/api/tasks/task-id", "authorization, content-type"),
    ("DELETE", "/api/tasks/task-id", "authorization"),
    ("POST", "/api/captures/extract-file", "authorization, content-type"),
])
def test_https_preflight_allows_auth_json_and_upload_headers(cors_client, method, path, headers):
    # Preflights carry requested header names without a bearer credential or body.
    allowed = preflight(cors_client, PRODUCTION, method, path, headers=headers)
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == PRODUCTION
    assert method in allowed.headers["access-control-allow-methods"].split(", ")
    allowed_headers = {header.strip().lower() for header in allowed.headers["access-control-allow-headers"].split(",")}
    assert allowed_headers.issuperset(headers.split(", "))


def test_production_only_does_not_fall_back_to_localhost(configure_origins, request):
    configure_origins(PRODUCTION)
    test_app = request.getfixturevalue("test_app")
    with TestClient(test_app) as client:
        assert preflight(client, PRODUCTION, "GET", ME).status_code == 200
        assert preflight(client, LOCAL, "GET", ME).status_code == 400


def test_empty_cors_disables_browser_access(configure_origins, request):
    configure_origins(" ")
    with TestClient(request.getfixturevalue("test_app")) as client:
        response = preflight(client, LOCAL, "GET", ME)
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize("value", [
    "*", "https://*.vercel.app", "null", "//app.example.test", "ftp://app.example.test",
    "https://", "https://app.example.test/api", "https://app.example.test?", "https://app.example.test#",
    "https://user:pass@app.example.test", "https://app.example.test:65536",
    "https://app.example.test:", "https://app.example.test\\path", "https://app.example.test\n.any",
    "https://[bad]", f"{PRODUCTION},*",
])
def test_invalid_origins_prevent_application_creation(configure_origins, request, value):
    configure_origins(value)
    with pytest.raises(ValueError, match="CORS_ORIGINS must contain exact HTTP"):
        request.getfixturevalue("test_app")


def test_config_parses_local_default_and_explicit_ipv6(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    assert Settings(_env_file=None).cors_origin_list == [LOCAL]
    assert Settings(_env_file=None, cors_origins=" http://[::1]:5173/ ").cors_origin_list == [
        "http://[::1]:5173",
    ]


def test_allowed_origin_receives_validation_cors_headers(cors_client):
    response = cors_client.post(
        "/api/auth/login", headers={"Origin": PRODUCTION}, json={"password": "synthetic"},
    )
    assert response.status_code == 422
    assert response.headers["access-control-allow-origin"] == PRODUCTION
    assert response.json()["detail"][0]["loc"] == ["body", "email"]


def test_rate_limited_response_exposes_retry_after(api, auth, fake_provider):
    limiter = UsageLimiter(1, 60, 10)
    api.app.dependency_overrides[get_usage_limiter] = lambda: limiter
    headers = {**auth, "Origin": LOCAL}
    payload = {"text": "Review notes", "timezone": "Africa/Lagos"}
    path = "/api/captures/extract"

    assert api.post(path, headers=headers, json=payload).status_code == 200
    limited = api.post(path, headers=headers, json=payload)
    assert limited.status_code == 429
    assert limited.headers["access-control-allow-origin"] == LOCAL
    assert limited.headers["access-control-expose-headers"] == "Retry-After"
    assert int(limited.headers["retry-after"]) > 0
    assert len(fake_provider.calls) == 1


def test_allowed_origin_can_upload_screenshot_with_bearer(api, auth, fake_provider):
    response = api.post(
        "/api/captures/extract-file",
        headers={**auth, "Origin": LOCAL},
        files={"file": ("preview.png", picture(), "image/png")},
        data={"timezone": "Africa/Lagos"},
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == LOCAL
    assert len(fake_provider.calls) == 1
