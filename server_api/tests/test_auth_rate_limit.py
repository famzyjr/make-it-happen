"""Authentication throttling, proxy identity and cleanup regression tests."""

import asyncio
from contextlib import suppress
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from threading import Event

import psycopg
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app import database
from app import auth_rate_limit
from app.config import Settings
from app.routers import auth as auth_routes
from app.security import hash_session_token

AUTH = "/api/auth"
CREDENTIALS = {"email": "missing@example.test", "password": "SyntheticPass9"}
ACCOUNT = {
    "name": "Synthetic Account",
    "email": "new@example.test",
    "password": "SyntheticPass9",
}


def post_login(app, email=CREDENTIALS["email"], client_ip="198.51.100.10", **headers):
    with TestClient(app, client=(client_ip, 12345)) as client:
        return client.post(
            f"{AUTH}/login",
            json={**CREDENTIALS, "email": email},
            headers=headers,
        )


def limiter_rows():
    with database.db_session() as db:
        return db.execute(
            "SELECT scope, key_digest, attempts FROM auth_rate_limits ORDER BY scope, key_digest"
        ).fetchall()


def test_failed_login_attempt_is_committed_before_authentication(api, test_settings):
    test_settings.auth_login_email_limit = 1

    failed = api.post(f"{AUTH}/login", json=CREDENTIALS)
    assert failed.status_code == 401
    assert failed.json() == {"detail": "Invalid email or password."}
    rows_after_failure = limiter_rows()
    assert {row["scope"] for row in rows_after_failure} == {
        "login_ip", "login_ip_email", "login_email"
    }
    assert all(row["attempts"] == 1 for row in rows_after_failure)

    limited = api.post(f"{AUTH}/login", json=CREDENTIALS)
    assert limited.status_code == 429
    assert limited.json() == {
        "detail": "Too many authentication attempts. Please try again later."
    }
    assert int(limited.headers["retry-after"]) > 0
    assert limiter_rows() != []
    for _ in range(3):
        assert api.post(f"{AUTH}/login", json=CREDENTIALS).status_code == 429
    email_row = next(row for row in limiter_rows() if row["scope"] == "login_email")
    assert email_row["attempts"] == 2


def test_normalized_email_limit_is_shared_across_client_ips(api, test_settings):
    test_settings.auth_login_ip_limit = 100
    test_settings.auth_login_ip_email_limit = 100
    test_settings.auth_login_email_limit = 1

    first = post_login(api.app, " Missing@Example.Test ", "198.51.100.20")
    second = post_login(api.app, "missing@example.test", "203.0.113.20")

    assert first.status_code == 401
    assert second.status_code == 429
    assert int(second.headers["retry-after"]) > 0
    assert [row["scope"] for row in limiter_rows()].count("login_email") == 1


def test_concurrent_distributed_attempts_share_email_bucket_without_deadlock(
    api, test_settings
):
    test_settings.auth_login_ip_limit = 100
    test_settings.auth_login_ip_email_limit = 100
    test_settings.auth_login_email_limit = 50

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(
            lambda ip: post_login(api.app, "same@example.test", ip).status_code,
            ("198.51.100.21", "203.0.113.21"),
        ))

    assert responses == [401, 401]
    email_row = next(row for row in limiter_rows() if row["scope"] == "login_email")
    assert email_row["attempts"] == 2


def test_ip_exhaustion_does_not_create_new_identifier_buckets(api, test_settings):
    test_settings.auth_login_ip_limit = 1
    test_settings.auth_login_ip_email_limit = 100
    test_settings.auth_login_email_limit = 100
    client_ip = "198.51.100.30"

    assert post_login(api.app, "first@example.test", client_ip).status_code == 401
    denied = post_login(api.app, "second@example.test", client_ip)

    assert denied.status_code == 429
    digests = {row["key_digest"] for row in limiter_rows()}
    assert auth_rate_limit._digest("login_email", "second@example.test") not in digests
    assert auth_rate_limit._digest(
        "login_ip_email", f"{client_ip}\0second@example.test"
    ) not in digests


def test_concurrent_login_admission_is_atomic_for_all_dimensions(api, test_settings):
    test_settings.auth_login_ip_limit = 2
    test_settings.auth_login_ip_email_limit = 1
    test_settings.auth_login_email_limit = 1

    def attempt(_):
        return post_login(api.app).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(attempt, range(2)))

    assert sorted(statuses) == [401, 429]
    assert {row["scope"] for row in limiter_rows()} == {
        "login_ip", "login_ip_email", "login_email"
    }
    assert all(row["attempts"] == 2 for row in limiter_rows())


def test_fixed_window_resets_at_database_window_boundary(api, test_settings):
    test_settings.auth_login_email_limit = 1
    assert api.post(f"{AUTH}/login", json=CREDENTIALS).status_code == 401
    with database.db_session() as db:
        db.execute(
            "UPDATE auth_rate_limits SET window_start = window_start - interval '1 hour', "
            "expires_at = expires_at - interval '1 hour'"
        )
    assert api.post(f"{AUTH}/login", json=CREDENTIALS).status_code == 401


def test_auth_429_is_accessible_to_allowed_browser_origins(api, test_settings):
    test_settings.auth_login_email_limit = 1
    headers = {"Origin": "http://localhost:5173"}
    assert api.post(f"{AUTH}/login", json=CREDENTIALS, headers=headers).status_code == 401
    response = api.post(f"{AUTH}/login", json=CREDENTIALS, headers=headers)
    assert response.status_code == 429
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert response.headers["access-control-expose-headers"] == "Retry-After"
    assert 1 <= int(response.headers["retry-after"]) <= test_settings.auth_login_window_seconds


def test_concurrent_registration_admission_is_atomic(api, test_settings):
    test_settings.auth_register_ip_limit = 2
    test_settings.auth_register_email_limit = 1

    def attempt(_):
        with TestClient(api.app, client=("198.51.100.46", 12345)) as client:
            return client.post(f"{AUTH}/register", json=ACCOUNT).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(attempt, range(2)))

    assert sorted(statuses) == [201, 429]
    assert {row["scope"] for row in limiter_rows()} == {
        "register_ip", "register_email"
    }
    assert all(row["attempts"] == 2 for row in limiter_rows())


def test_registration_limits_and_normalized_email(api, test_settings):
    test_settings.auth_register_ip_limit = 100
    test_settings.auth_register_email_limit = 1

    with TestClient(api.app, client=("198.51.100.41", 12345)) as first_client:
        first = first_client.post(f"{AUTH}/register", json=ACCOUNT)
    with TestClient(api.app, client=("198.51.100.42", 12345)) as second_client:
        second = second_client.post(
            f"{AUTH}/register", json={**ACCOUNT, "email": " NEW@EXAMPLE.TEST "}
        )

    assert first.status_code == 201
    assert second.status_code == 429
    assert int(second.headers["retry-after"]) > 0


def test_registration_ip_limit_prevents_new_email_bucket(api, test_settings):
    test_settings.auth_register_ip_limit = 1
    test_settings.auth_register_email_limit = 100
    ip = "198.51.100.45"
    with TestClient(api.app, client=(ip, 12345)) as client:
        assert client.post(f"{AUTH}/register", json=ACCOUNT).status_code == 201
        denied = client.post(
            f"{AUTH}/register", json={**ACCOUNT, "email": "other@example.test"}
        )
    assert denied.status_code == 429
    assert auth_rate_limit._digest("register_email", "other@example.test") not in {
        row["key_digest"] for row in limiter_rows()
    }


def test_configurable_auth_limit_defaults():
    config = Settings(_env_file=None)
    assert (config.auth_login_ip_limit, config.auth_login_ip_email_limit) == (20, 10)
    assert (config.auth_login_email_limit, config.auth_login_window_seconds) == (50, 900)
    assert (config.auth_register_ip_limit, config.auth_register_email_limit) == (10, 3)
    assert config.auth_register_window_seconds == 3600


def test_limiter_missing_or_invalid_key_fails_closed(api, test_settings):
    test_settings.auth_rate_limit_hmac_key = SecretStr("")
    missing = api.post(f"{AUTH}/login", json=CREDENTIALS)
    assert missing.status_code == 503
    assert "AUTH_RATE_LIMIT_HMAC_KEY" not in missing.text

    test_settings.auth_rate_limit_hmac_key = SecretStr("short")
    invalid = api.post(f"{AUTH}/login", json=CREDENTIALS)
    assert invalid.status_code == 503
    assert "short" not in invalid.text


def test_production_requires_hmac_secret_and_explicit_proxy_ranges():
    with pytest.raises(ValueError, match="AUTH_RATE_LIMIT_HMAC_KEY"):
        Settings(_env_file=None, environment="production")

    with pytest.raises(ValueError, match="TRUSTED_PROXY_CIDRS"):
        Settings(
            _env_file=None,
            environment="production",
            auth_rate_limit_hmac_key="a" * 64,
        )

    with pytest.raises(ValueError, match="TRUSTED_PROXY_CIDRS"):
        Settings(_env_file=None, trusted_proxy_cidrs="10.0.0.0/8,not-an-ip")


def test_limiter_database_failure_is_a_sanitized_503(api, monkeypatch):
    def unavailable():
        raise psycopg.OperationalError("private database connection detail")

    monkeypatch.setattr(auth_rate_limit, "_connect_limiter_database", unavailable)
    response = api.post(f"{AUTH}/login", json=CREDENTIALS)

    assert response.status_code == 503
    assert response.json() == {
        "detail": "Authentication is temporarily unavailable. Please try again later."
    }
    assert "private database connection detail" not in response.text


def test_limiter_capacity_is_hard_bounded_and_fails_closed(api, test_settings):
    test_settings.auth_rate_limit_max_rows = 1000
    with database.db_session() as db:
        db.execute("UPDATE auth_rate_limit_capacity SET active_rows = 1000 WHERE id = 1")

    response = api.post(f"{AUTH}/login", json=CREDENTIALS)

    assert response.status_code == 503
    with database.db_session() as db:
        assert db.execute("SELECT count(*) AS count FROM auth_rate_limits").fetchone()["count"] == 0
        assert db.execute(
            "SELECT active_rows FROM auth_rate_limit_capacity WHERE id = 1"
        ).fetchone()["active_rows"] == 1000


def test_untrusted_forwarded_headers_cannot_rotate_the_client_bucket(
    test_settings, request
):
    test_settings.trusted_proxy_cidrs = "10.0.0.0/8"
    test_settings.auth_login_ip_limit = 1
    test_settings.auth_login_ip_email_limit = 100
    test_settings.auth_login_email_limit = 100
    app = request.getfixturevalue("test_app")

    first = post_login(app, "first@example.test", "198.51.100.70", **{
        "X-Forwarded-For": "192.0.2.1"
    })
    second = post_login(app, "second@example.test", "198.51.100.70", **{
        "X-Forwarded-For": "192.0.2.2"
    })

    assert first.status_code == 401
    assert second.status_code == 429


def test_configured_proxy_forwarded_address_is_used(test_settings, request):
    test_settings.trusted_proxy_cidrs = "10.0.0.0/8"
    test_settings.auth_login_ip_limit = 1
    test_settings.auth_login_ip_email_limit = 100
    test_settings.auth_login_email_limit = 100
    app = request.getfixturevalue("test_app")

    first = post_login(app, "first@example.test", "10.0.0.8", **{
        "X-Forwarded-For": "198.51.100.80"
    })
    second = post_login(app, "second@example.test", "10.0.0.8", **{
        "X-Forwarded-For": "198.51.100.81"
    })

    assert first.status_code == 401
    assert second.status_code == 401


def test_cleanup_deletes_at_most_500_expired_rows_and_preserves_active(api):
    with database.db_session() as db:
        for index in range(501):
            db.execute(
                "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) "
                "VALUES (%s, 1, %s, %s)",
                (hash_session_token(f"expired-cleanup-{index}"), "2000-01-01T00:00:00+00:00", "2000-01-02T00:00:00+00:00"),
            )
            digest = auth_rate_limit._digest("login_ip", f"expired-cleanup-{index}")
            db.execute(
                """INSERT INTO auth_rate_limits
                (scope, key_digest, window_seconds, window_start, expires_at, attempts)
                VALUES ('login_ip', %s, 900, %s, %s, 1)""",
                (digest, datetime(2000, 1, 1, tzinfo=timezone.utc), datetime(2000, 1, 1, 0, 15, tzinfo=timezone.utc)),
            )
        db.execute(
            "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) "
            "VALUES (%s, 1, %s, %s)",
            (hash_session_token("active-cleanup-session"), "2099-01-01T00:00:00+00:00", "2099-01-02T00:00:00+00:00"),
        )
        active_digest = auth_rate_limit._digest("login_ip", "active-cleanup-counter")
        db.execute(
            """INSERT INTO auth_rate_limits
            (scope, key_digest, window_seconds, window_start, expires_at, attempts)
            VALUES ('login_ip', %s, 900, %s, %s, 1)""",
            (active_digest, datetime(2099, 1, 1, tzinfo=timezone.utc), datetime(2099, 1, 1, 0, 15, tzinfo=timezone.utc)),
        )
        db.execute("UPDATE auth_rate_limit_capacity SET active_rows = 502 WHERE id = 1")

    assert database.cleanup_expired_rows(now=datetime(2026, 1, 1, tzinfo=timezone.utc)) == (500, 500)
    assert database.cleanup_expired_rows(now=datetime(2026, 1, 1, tzinfo=timezone.utc)) == (1, 1)
    with database.db_session() as db:
        assert db.execute(
            "SELECT count(*) AS count FROM sessions WHERE expires_at < '2026-01-01T00:00:00+00:00'"
        ).fetchone()["count"] == 0
        assert db.execute(
            "SELECT count(*) AS count FROM sessions WHERE token_hash = %s",
            (hash_session_token("active-cleanup-session"),),
        ).fetchone()["count"] == 1
        assert db.execute(
            "SELECT count(*) AS count FROM auth_rate_limits WHERE expires_at < '2026-01-01T00:00:00+00:00'"
        ).fetchone()["count"] == 0
        assert db.execute(
            "SELECT count(*) AS count FROM auth_rate_limits WHERE key_digest = %s",
            (active_digest,),
        ).fetchone()["count"] == 1
        assert db.execute(
            "SELECT active_rows FROM auth_rate_limit_capacity WHERE id = 1"
        ).fetchone()["active_rows"] == 1


def test_concurrent_cleanup_is_safe_and_bounded(api):
    with database.db_session() as db:
        for index in range(400):
            db.execute(
                "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) "
                "VALUES (%s, 1, %s, %s)",
                (hash_session_token(f"parallel-expired-{index}"), "2000-01-01T00:00:00+00:00", "2000-01-02T00:00:00+00:00"),
            )
            db.execute(
                """INSERT INTO auth_rate_limits
                (scope, key_digest, window_seconds, window_start, expires_at, attempts)
                VALUES ('login_ip', %s, 900, %s, %s, 1)""",
                (
                    auth_rate_limit._digest("login_ip", f"parallel-expired-{index}"),
                    datetime(2000, 1, 1, tzinfo=timezone.utc),
                    datetime(2000, 1, 1, 0, 15, tzinfo=timezone.utc),
                ),
            )
        db.execute("UPDATE auth_rate_limit_capacity SET active_rows = 400 WHERE id = 1")

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: database.cleanup_expired_rows(), range(2)))

    assert all(0 <= sessions <= 500 and 0 <= counters <= 500 for sessions, counters in results)
    with database.db_session() as db:
        assert db.execute(
            "SELECT count(*) AS count FROM sessions WHERE expires_at < '2026-01-01T00:00:00+00:00'"
        ).fetchone()["count"] == 0
        assert db.execute(
            "SELECT count(*) AS count FROM auth_rate_limits WHERE expires_at < statement_timestamp()"
        ).fetchone()["count"] == 0
        assert db.execute(
            "SELECT active_rows FROM auth_rate_limit_capacity WHERE id = 1"
        ).fetchone()["active_rows"] == 0


def test_background_cleanup_starts_and_stops_with_lifespan(test_settings, request, monkeypatch):
    started = Event()

    def cleanup():
        started.set()
        return 0, 0

    monkeypatch.setattr(database, "cleanup_expired_rows", cleanup)
    app = request.getfixturevalue("test_app")
    with TestClient(app, client=("198.51.100.90", 12345)) as client:
        assert client.get("/health").status_code == 200
        assert started.wait(timeout=5)
        task = app.state.cleanup_task
        assert task is not None and not task.done()
    assert task.cancelled()


def test_startup_cleanup_failure_does_not_block_application(
    test_settings, request, monkeypatch, caplog
):
    def fail_cleanup():
        raise psycopg.OperationalError("private database diagnostic")

    monkeypatch.setattr(database, "cleanup_expired_rows", fail_cleanup)
    app = request.getfixturevalue("test_app")
    with TestClient(app, client=("198.51.100.91", 12345)) as client:
        assert client.get("/health").status_code == 200
    assert "private database diagnostic" not in caplog.text


def test_periodic_cleanup_failure_is_logged_safely_and_cancels(monkeypatch):
    from app import main as main_module

    warning_logged = Event()
    monkeypatch.setattr(main_module, "CLEANUP_INTERVAL_SECONDS", 0)

    def fail_cleanup():
        raise psycopg.OperationalError("private database diagnostic")

    class SafeLogger:
        @staticmethod
        def warning(_message):
            warning_logged.set()

    monkeypatch.setattr(main_module, "cleanup_expired_rows", fail_cleanup)
    monkeypatch.setattr(main_module, "logger", SafeLogger())

    async def exercise():
        task = asyncio.create_task(main_module._cleanup_loop())
        assert await asyncio.to_thread(warning_logged.wait, 5)
        assert not task.done()
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        return task.cancelled()

    assert asyncio.run(exercise())
