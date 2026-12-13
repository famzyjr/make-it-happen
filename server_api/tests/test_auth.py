"""Exercise authentication with the production routes and disposable PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from app import database, dependencies, security
from app.routers import auth as auth_routes

AUTH = "/api/auth"
TASKS = "/api/tasks"
ACCOUNT = {"name": " Ada Okafor ", "email": " ADA@example.test ", "password": " SyntheticPass9 "}
LOGIN = {key: ACCOUNT[key] for key in ("email", "password")}
SECRET = "SyntheticSecret9"


@pytest.fixture
def client(test_app):
    with TestClient(test_app, client=("198.51.100.10", 12345)) as client:
        yield client


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def signup(client, **changes):
    response = client.post(f"{AUTH}/register", json={**ACCOUNT, **changes})
    assert response.status_code == 201, response.text
    return response.json()


def stored_accounts():
    with database.db_session() as db:
        users = db.execute("SELECT * FROM users ORDER BY id").fetchall()
        sessions = db.execute("SELECT * FROM sessions ORDER BY token_hash").fetchall()
    return users, sessions


def test_auth_storage_and_login_contract(client):
    registered = signup(client)
    assert set(registered) == {"access_token", "token_type", "user"}
    assert registered["token_type"] == "bearer"
    user = registered["user"]
    assert set(user) == {"id", "name", "email", "created_at"}
    assert type(user["id"]) is int
    assert user["name"] == "Ada Okafor"
    assert user["email"] == "ada@example.test"
    assert datetime.fromisoformat(user["created_at"]).tzinfo == timezone.utc

    users, sessions = stored_accounts()
    assert len(users) == len(sessions) == 1
    assert users[0]["password_hash"] != ACCOUNT["password"]
    assert security.verify_password(ACCOUNT["password"], users[0]["password_hash"])
    token = registered["access_token"]
    assert sessions[0]["token_hash"] == security.hash_session_token(token)
    assert token not in tuple(sessions[0].values())
    assert sessions[0]["user_id"] == user["id"]

    for credentials in (
        {**LOGIN, "password": ACCOUNT["password"].strip()},
        {**LOGIN, "email": "unknown@example.test"},
    ):
        denied = client.post(f"{AUTH}/login", json=credentials)
        assert denied.status_code == 401
        assert denied.json() == {"detail": "Invalid email or password."}
        assert denied.headers["www-authenticate"] == "Bearer"
    assert stored_accounts() == (users, sessions)

    login = client.post(f"{AUTH}/login", json={**LOGIN, "email": "  Ada@EXAMPLE.TEST "})
    assert login.status_code == 200
    assert set(login.json()) == set(registered)
    assert login.json()["user"] == user
    assert login.json()["token_type"] == "bearer"
    assert login.json()["access_token"] != token
    assert len(stored_accounts()[1]) == 2
    for session in (token, login.json()["access_token"]):
        me = client.get(f"{AUTH}/me", headers=bearer(session))
        assert me.status_code == 200
        assert me.json() == user


@pytest.mark.parametrize(("name", "email", "password"), [
    (" Aé ", " X@Y.Z ", "Abcdefg1"),
    (" " + "é" * 60 + " ", " " + "X" * 247 + "@Y.Test ", "A9" + "🙌" * 126),
])
def test_register_accepts_boundaries(client, name, email, password):
    user = signup(client, name=name, email=email, password=password)["user"]
    assert user["name"] == name.strip()
    assert user["email"] == email.strip().lower()
    assert client.post(f"{AUTH}/login", json={
        "email": email.strip(), "password": password,
    }).status_code == 200


def test_login_accepts_legacy_password_below_registration_minimum(client):
    with database.db_session() as db:
        db.execute(
            "INSERT INTO users (name, email, password_hash, created_at) VALUES (%s, %s, %s, %s)",
            ("Legacy", "legacy@example.test", security.hash_password("x"), "2026-12-10T08:00:00Z"),
        )
    login = client.post(f"{AUTH}/login", json={"email": " LEGACY@example.test ", "password": "x"})
    assert login.status_code == 200
    assert login.json()["user"]["email"] == "legacy@example.test"


def test_login_verifies_a_password_hash_for_both_credential_failures(client, monkeypatch):
    signup(client)
    users, sessions = stored_accounts()
    verified_hashes = []

    def track_verification(password, stored_hash):
        verified_hashes.append(stored_hash)
        return security.verify_password(password, stored_hash)

    monkeypatch.setattr(auth_routes, "verify_password", track_verification)
    wrong_password = {**LOGIN, "password": "WrongPassword9"}
    for email in (LOGIN["email"], "unknown@example.test"):
        response = client.post(f"{AUTH}/login", json={**wrong_password, "email": email})
        assert response.status_code == 401
        assert response.json() == {"detail": "Invalid email or password."}
        assert response.headers["www-authenticate"] == "Bearer"
    assert verified_hashes == [users[0]["password_hash"], auth_routes.UNKNOWN_ACCOUNT_PASSWORD_HASH]
    assert stored_accounts() == (users, sessions)


def test_sequential_duplicate_email(client):
    signup(client)
    duplicate = client.post(f"{AUTH}/register", json={**ACCOUNT, "email": "ada@EXAMPLE.test"})
    assert duplicate.status_code == 409
    assert duplicate.json() == {"detail": "An account with this email already exists."}
    assert tuple(map(len, stored_accounts())) == (1, 1)


def test_concurrent_duplicate_email(client, monkeypatch):
    # Both requests have obtained their own PostgreSQL connection before entering
    # the hash function. Run real hashing, inserts, constraints and commits.
    ready = Barrier(2)

    def synchronized_hash(password):
        ready.wait(timeout=10)
        return security.hash_password(password)

    monkeypatch.setattr(auth_routes, "hash_password", synchronized_hash)

    def register(email):
        with closing(TestClient(client.app, client=("198.51.100.11", 12345))) as peer:
            return peer.post(f"{AUTH}/register", json={**ACCOUNT, "email": email})

    with ThreadPoolExecutor(2) as executor:
        responses = list(executor.map(register, (" Ada@EXAMPLE.test ", "ada@example.test")))
    assert sorted(response.status_code for response in responses) == [201, 409]
    success, conflict = sorted(responses, key=lambda response: response.status_code)
    assert conflict.json() == {"detail": "An account with this email already exists."}
    users, sessions = stored_accounts()
    assert len(users) == len(sessions) == 1
    assert users[0]["email"] == "ada@example.test"
    assert sessions[0]["user_id"] == users[0]["id"]
    assert sessions[0]["token_hash"] == security.hash_session_token(success.json()["access_token"])


@pytest.mark.parametrize("table", ["users", "sessions"])
def test_registration_statement_failure_rolls_back(client, table):
    with database.db_session() as db:
        db.execute("""
            CREATE OR REPLACE FUNCTION fail_insert_test() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                RAISE EXCEPTION 'internal test failure';
            END;
            $$
        """)
        db.execute(
            f"CREATE TRIGGER fail_insert BEFORE INSERT ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION fail_insert_test()"
        )
    # Reuse the running lifespan. A new startup correctly refuses the injected trigger.
    with closing(TestClient(
        client.app, raise_server_exceptions=False, client=("198.51.100.10", 12345)
    )) as peer:
        response = peer.post(f"{AUTH}/register", json=ACCOUNT)
    assert response.status_code == 500
    assert "internal test failure" not in response.text
    assert stored_accounts() == ([], [])
    with database.db_session() as db:
        db.execute(f"DROP TRIGGER fail_insert ON {table}")
    signup(client)


@pytest.mark.parametrize(("operation", "event"), [
    ("register", "INSERT"), ("login", "INSERT"), ("logout", "DELETE"),
])
def test_auth_writes_fail_before_success_if_commit_fails(client, operation, event):
    headers, payload = {}, ACCOUNT
    if operation != "register":
        registered = signup(client)
        headers = bearer(registered["access_token"])
        payload = LOGIN if operation == "login" else None
    before = stored_accounts()

    with database.db_session() as db:
        db.execute("""
            CREATE TABLE commit_fault (
                user_id BIGINT REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
            )
        """)
        db.execute("""
            CREATE OR REPLACE FUNCTION fail_commit_test() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                INSERT INTO commit_fault (user_id) VALUES (-1);
                RETURN NULL;
            END;
            $$
        """)
        db.execute(
            f"CREATE TRIGGER fail_commit AFTER {event} ON sessions "
            "FOR EACH ROW EXECUTE FUNCTION fail_commit_test()"
        )
    # Reuse the running lifespan. A new startup correctly refuses the injected trigger.
    with closing(TestClient(
        client.app, raise_server_exceptions=False, client=("198.51.100.10", 12345)
    )) as peer:
        failed = peer.post(f"{AUTH}/{operation}", json=payload, headers=headers)
    assert failed.status_code == 500
    assert "FOREIGN KEY" not in failed.text
    assert stored_accounts() == before
    with database.db_session() as db:
        assert db.execute("SELECT count(*) AS count FROM commit_fault").fetchone()["count"] == 0
        db.execute("DROP TRIGGER fail_commit ON sessions")
    if operation != "register":
        assert client.get(f"{AUTH}/me", headers=headers).status_code == 200
    assert client.post(f"{AUTH}/{operation}", json=payload, headers=headers).status_code == {
        "register": 201, "login": 200, "logout": 204,
    }[operation]


@pytest.mark.parametrize("value", [None, "Bearer", "Bearer    ", "Bearer a b", "Bearer unknown", "Basic opaque"])
def test_invalid_authorization(client, value):
    headers = {"Authorization": value} if value is not None else {}
    for response in (
        client.get(f"{AUTH}/me", headers=headers),
        client.post(f"{AUTH}/logout", headers=headers),
    ):
        assert response.status_code == 401
        assert response.json() == {"detail": "Invalid or expired session"}
        assert response.headers["www-authenticate"] == "Bearer"


def test_expiration_boundary_and_retained_rows(client, test_settings, monkeypatch):
    start = datetime(2026, 12, 10, 8, tzinfo=timezone.utc)
    now = start
    monkeypatch.setattr(test_settings, "session_expire_days", 2)
    monkeypatch.setattr(auth_routes, "utcnow", lambda: now)
    monkeypatch.setattr(dependencies, "utcnow", lambda: now)
    headers = bearer(signup(client)["access_token"])
    _, sessions = stored_accounts()
    expiry = start + timedelta(days=2)
    assert sessions[0]["created_at"] == start.isoformat()
    assert sessions[0]["expires_at"] == expiry.isoformat()

    now = expiry - timedelta(microseconds=1)
    assert client.get(f"{AUTH}/me", headers=headers).status_code == 200
    for now in (expiry, expiry + timedelta(microseconds=1)):
        assert client.get(f"{AUTH}/me", headers=headers).status_code == 401
        assert client.post(f"{AUTH}/logout", headers=headers).status_code == 401
        assert stored_accounts()[1] == sessions


def test_concurrent_logout_revokes_the_session_once(client, monkeypatch):
    headers = bearer(signup(client)["access_token"])
    ready = Barrier(2)

    def synchronized_clock():
        # The auth dependency reads the session before consulting this clock.
        ready.wait(timeout=10)
        return security.utcnow()

    def logout():
        with closing(TestClient(client.app, client=("198.51.100.12", 12345))) as peer:
            return peer.post(f"{AUTH}/logout", headers=headers)

    with monkeypatch.context() as patch:
        patch.setattr(dependencies, "utcnow", synchronized_clock)
        with ThreadPoolExecutor(2) as executor:
            requests = [executor.submit(logout) for _ in range(2)]
            success, denied = sorted((request.result() for request in requests), key=lambda r: r.status_code)

    assert success.status_code == 204
    assert success.content == b""
    assert denied.status_code == 401
    assert denied.headers["www-authenticate"] == "Bearer"
    assert denied.json() == {"detail": "Invalid or expired session"}
    assert stored_accounts()[1] == []
    assert client.get(f"{AUTH}/me", headers=headers).status_code == 401


@pytest.mark.parametrize(("endpoint", "changes", "expected_fields"), [
    ("register", {"name": " x "}, {"name"}),
    ("register", {"name": "x" * 61}, {"name"}),
    ("register", {"email": "x" * 248 + "@y.test"}, {"email"}),
    ("register", {"email": "invalid-address"}, {"email"}),
    ("register", {"name": "Ada" + chr(0) + "Okafor"}, {"name"}),
    ("register", {"email": "a" + chr(0) + "da@example.test"}, {"email"}),
    ("login", {"email": "a" + chr(0) + "da@example.test"}, {"email"}),
    ("register", {"password": "Short9"}, {"password"}),
    ("register", {"password": SECRET * 10}, {"password"}),
    ("register", {"password": "lowercase9"}, {"password"}),
    ("register", {"password": "NoDigitSecret"}, {"password"}),
    ("register", {"password": {"nested": SECRET}}, {"password"}),
    ("register", {"name": None, "email": None}, {"name", "email"}),
    ("register", {"name": "", "email": "invalid", "password": "Short9"}, {"name", "email", "password"}),
    ("login", {"password": []}, {"password"}),
    ("login", {"password": ""}, {"password"}),
    ("login", {"password": SECRET * 10}, {"password"}),
    ("login", {"email": "a" * 255}, {"email"}),
    ("login", {"email": None}, {"email"}),
])
def test_validation_errors_are_field_level_and_redacted(client, caplog, endpoint, changes, expected_fields):
    payload = {**(ACCOUNT if endpoint == "register" else LOGIN), "password": SECRET, **changes}
    # Null sentinels omit required properties, so FastAPI's underlying
    # validation error would include the entire credential-bearing object.
    payload = {key: value for key, value in payload.items() if value is not None}
    response = client.post(f"{AUTH}/{endpoint}", json=payload)
    assert response.status_code == 422
    details = response.json()["detail"]
    assert {error["loc"][-1] for error in details} == expected_fields
    assert all(set(error) == {"loc", "msg", "type"} and error["msg"] for error in details)
    assert SECRET not in response.text + caplog.text
    assert "ada@example.test" not in response.text.lower()
    raw_password = payload["password"]
    if isinstance(raw_password, str) and raw_password:
        assert raw_password not in response.text + caplog.text


@pytest.mark.parametrize("endpoint", ["register", "login"])
@pytest.mark.parametrize("body", [
    '{"password":"SyntheticSecret9",',
    '[{"email":"ada@example.test","password":"SyntheticSecret9"}]',
    '"SyntheticSecret9"',
])
def test_invalid_auth_bodies_are_redacted(client, endpoint, body):
    response = client.post(f"{AUTH}/{endpoint}", content=body, headers={"Content-Type": "application/json"})
    assert response.status_code == 422
    assert SECRET not in response.text
    assert "ada@example.test" not in response.text
    assert response.json()["detail"][0]["loc"][0] == "body"


def test_validation_compatibility_for_task_subtask_and_ai(api, auth, fake_provider):
    task = api.post(TASKS, headers=auth, json={"title": "Keep existing validation"})
    assert task.status_code == 201
    for path, payload in (
        (TASKS, {"title": 42}),
        (f"{TASKS}/{task.json()['id']}/subtasks", {"subtasks": [{"title": 42}]}),
        ("/api/captures/extract", {"text": 42, "timezone": "Africa/Lagos"}),
    ):
        response = api.post(path, headers=auth, json=payload)
        assert response.status_code == 422
        expected_keys = {"detail", "code"} if "captures" in path else {"detail"}
        assert set(response.json()) == expected_keys
        assert all(set(error) == {"loc", "msg", "type"} for error in response.json()["detail"])
    assert not fake_provider.calls


def test_authenticated_workflow_and_durable_per_session_logout(api, fake_provider):
    first = signup(api)
    token = first["access_token"]
    headers = bearer(token)
    assert api.get(f"{AUTH}/me", headers=headers).json() == first["user"]

    task = api.post(TASKS, json={"title": "Prepare a demo"}, headers=headers)
    assert task.status_code == 201
    task_path = f"{TASKS}/{task.json()['id']}"
    appended = api.post(f"{task_path}/subtasks", json={"subtasks": [{"title": "Rehearse"}]}, headers=headers)
    assert appended.status_code == 201
    persisted = api.get(task_path, headers=headers).json()
    assert persisted["subtasks"][0]["title"] == "Rehearse"
    do_next = api.get(f"{TASKS}/do-next?timezone=Africa/Lagos", headers=headers)
    assert do_next.status_code == 200
    assert do_next.json()["items"][0]["task_id"] == task.json()["id"]

    login = api.post(f"{AUTH}/login", json=LOGIN)
    assert login.status_code == 200
    existing_session = bearer(login.json()["access_token"])
    other_session = bearer("synthetic-token-2")
    assert api.get(f"{AUTH}/me", headers=other_session).json()["id"] == 2
    users, sessions = stored_accounts()

    logout = api.post(f"{AUTH}/logout", headers=headers)
    assert logout.status_code == 204
    assert logout.content == b""
    assert api.post(f"{AUTH}/logout", headers=headers).status_code == 401
    assert api.get(f"{AUTH}/me", headers=headers).status_code == 401
    assert api.get(task_path, headers=headers).status_code == 401
    assert api.post(f"{task_path}/subtasks", json={"subtasks": [{"title": "Denied"}]}, headers=headers).status_code == 401
    assert api.get(f"{TASKS}/do-next?timezone=Africa/Lagos", headers=headers).status_code == 401
    for path, payload in (
        (f"{TASKS}/breakdown", {"title": "Rehearse"}),
        ("/api/captures/extract", {"text": "Rehearse", "timezone": "Africa/Lagos"}),
        ("/api/captures/extract-file", None),
    ):
        assert api.post(path, json=payload, headers=headers).status_code == 401
    assert not fake_provider.calls
    assert stored_accounts() == (
        users, [row for row in sessions if row["token_hash"] != security.hash_session_token(token)],
    )

    assert api.get(task_path, headers=existing_session).json() == persisted
    assert api.get(f"{AUTH}/me", headers=other_session).status_code == 200
    relogin = api.post(f"{AUTH}/login", json=LOGIN)
    assert relogin.status_code == 200
    assert api.get(task_path, headers=bearer(relogin.json()["access_token"])).json() == persisted
    second = signup(api, email="second@example.test")
    second_headers = bearer(second["access_token"])
    assert api.get(f"{AUTH}/me", headers=second_headers).json() == second["user"]
    assert second["user"]["id"] != first["user"]["id"]
    assert api.get(task_path, headers=second_headers).status_code == 404
    assert api.get(TASKS, headers=second_headers).json()["items"] == []


def test_auth_openapi_and_startup(client, test_settings):
    with database.db_session() as db:
        assert db.execute("SELECT 1 AS ok").fetchone()["ok"] == 1
    assert client.get("/health").json() == {"environment": "test", "status": "ok"}

    schema = client.get("/openapi.json").json()
    assert schema["components"]["securitySchemes"]["HTTPBearer"]["scheme"] == "bearer"
    for path, method, codes in (
        ("register", "post", {"201", "409", "422", "429", "503"}),
        ("login", "post", {"200", "401", "422", "429", "503"}),
        ("me", "get", {"200", "401"}),
        ("logout", "post", {"204", "401"}),
    ):
        operation = schema["paths"][f"{AUTH}/{path}"][method]
        assert set(operation["responses"]) == codes
        if "422" in codes:
            details = operation["responses"]["422"]["content"]["application/json"]["schema"]
            assert details["$ref"].endswith("/AuthValidationError")
        else:
            assert {"HTTPBearer": []} in operation["security"]
    assert "content" not in schema["paths"][f"{AUTH}/logout"]["post"]["responses"]["204"]
