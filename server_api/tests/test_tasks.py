"""Assembled-app tests for task CRUD using real bearer sessions and PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from uuid import UUID, uuid4

import psycopg
import pytest

from app import database, task_store
from app.ai.breakdown import BreakdownService
from app.routers.task_breakdown import get_breakdown_service
from app.task_schemas import Task

TASKS = "/api/tasks"
OTHER_AUTH = {"Authorization": "Bearer synthetic-token-2"}
TASK_FIELDS = {
    "id", "title", "description", "category", "priority", "status", "due_date",
    "estimated_minutes", "created_at", "updated_at", "completed_at", "subtasks",
}
STEP_FIELDS = {"id", "title", "position", "estimated_minutes", "completed_at"}


def create(api, auth, **payload):
    response = api.post(TASKS, headers=auth, json={"title": "Prepare showcase", **payload})
    assert response.status_code == 201, response.text
    task = response.json()
    assert set(task) == TASK_FIELDS
    assert UUID(task["id"]).version == 4
    for step in task["subtasks"]:
        assert set(step) == STEP_FIELDS
        assert UUID(step["id"]).version == 4
    return task


def read(api, auth, task_id):
    response = api.get(f"{TASKS}/{task_id}", headers=auth)
    assert response.status_code == 200, response.text
    return response.json()


def patch(api, auth, task_id, **changes):
    response = api.patch(f"{TASKS}/{task_id}", headers=auth, json=changes)
    assert response.status_code == 200, response.text
    assert set(response.json()) == TASK_FIELDS
    return response.json()


def rows():
    with database.db_session() as db:
        return {
            table: [tuple(row.values()) for row in db.execute(f"SELECT * FROM {table} ORDER BY 1")]
            for table in ("tasks", "subtasks", "users", "sessions")
        }


@pytest.fixture
def task_clock(monkeypatch):
    def set_time(seconds):
        instant = datetime(2026, 12, 10, 8, 0, seconds, tzinfo=timezone.utc)
        monkeypatch.setattr(task_store, "utcnow", lambda: instant)
        return instant.isoformat().replace("+00:00", "Z")

    set_time(0)
    return set_time


@pytest.mark.parametrize("method,individual", [
    ("GET", False), ("GET", True), ("POST", False), ("PATCH", True), ("DELETE", True),
])
@pytest.mark.parametrize("session", [None, "invalid", "expired-token", "revoked"])
def test_all_routes_require_valid_session(api, auth, method, individual, session):
    task = create(api, auth)
    if session == "revoked":
        assert api.post("/api/auth/logout", headers=OTHER_AUTH).status_code == 204
        session = "synthetic-token-2"
    headers = {"Authorization": f"Bearer {session}"} if session else {}
    path = f"{TASKS}/{task['id']}" if individual else TASKS
    kwargs = {"json": {"title": "Authorized only"}} if method in ("POST", "PATCH") else {}
    response = api.request(method, path, headers=headers, **kwargs)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json() == {"detail": "Invalid or expired session"}
    assert read(api, auth, task["id"]) == task


def test_title_only_and_empty_list(api, auth, task_clock):
    now = task_clock(0)
    assert api.get(TASKS, headers=auth).json() == {"items": []}
    task = create(api, auth, title=" \tGo\n ")
    assert task == {
        "id": task["id"], "title": "Go", "description": "", "category": "personal",
        "priority": "medium", "status": "pending", "due_date": None,
        "estimated_minutes": None, "created_at": now, "updated_at": now,
        "completed_at": None, "subtasks": [],
    }
    assert read(api, auth, task["id"]) == task
    assert api.get(TASKS, headers=auth).json() == {"items": [task]}


def test_completed_creation_with_maximum_steps_and_boundaries(api, auth, task_clock):
    now = task_clock(1)
    steps = [
        {"title": " \tGo\n ", "estimated_minutes": 1},
        {"title": "x" * 100, "estimated_minutes": 1440},
        *[{"title": f"Step {index}", "estimated_minutes": None} for index in range(6)],
    ]
    task = create(
        api, auth, title="t" * 100, description="d" * 500, category="project",
        priority="high", status="completed", due_date="2028-02-29",
        estimated_minutes=1440, subtasks=steps,
    )
    assert task["title"] == "t" * 100
    assert task["description"] == "d" * 500
    assert task["category"] == "project"
    assert task["priority"] == "high"
    assert task["status"] == "completed"
    assert task["created_at"] == task["updated_at"] == task["completed_at"] == now
    assert task["due_date"] == "2028-02-29"
    assert task["estimated_minutes"] == 1440
    assert len({task["id"], *(step["id"] for step in task["subtasks"])}) == 9
    for position, (step, supplied) in enumerate(zip(task["subtasks"], steps, strict=True)):
        assert step["position"] == position
        assert step["title"] == supplied["title"].strip()
        assert step["estimated_minutes"] == supplied["estimated_minutes"]
        assert step["completed_at"] is None
    assert read(api, auth, task["id"]) == task
    with database.db_session() as db:
        assert db.execute("SELECT user_id FROM tasks WHERE id = %s", (task["id"],)).fetchone()["user_id"] == 1
        assert db.execute("SELECT COUNT(*) AS count FROM subtasks WHERE task_id = %s", (task["id"],)).fetchone()["count"] == 8


def test_one_step_and_explicit_nulls(api, auth):
    task = create(api, auth, due_date=None, estimated_minutes=None, subtasks=[{"title": "Draft outline"}])
    assert task["due_date"] is task["estimated_minutes"] is None
    step, = task["subtasks"]
    assert step["position"] == 0
    assert step["estimated_minutes"] is step["completed_at"] is None


@pytest.mark.parametrize("method", ["GET", "PATCH", "DELETE"])
def test_missing_and_foreign_tasks_are_indistinguishable(api, auth, method):
    other = create(api, OTHER_AUTH, title="Foreign task", subtasks=[{"title": "Foreign subtask"}])
    before = rows()
    kwargs = {"json": {"title": "Changed"}} if method == "PATCH" else {}
    foreign = api.request(method, f"{TASKS}/{other['id']}", headers=auth, **kwargs)
    missing = api.request(method, f"{TASKS}/{uuid4()}", headers=auth, **kwargs)
    assert foreign.status_code == missing.status_code == 404
    assert foreign.json() == missing.json() == {"detail": "Task not found."}
    assert api.get(TASKS, headers=auth).json() == {"items": []}
    assert api.get(TASKS, headers=OTHER_AUTH).json() == {"items": [other]}
    assert rows() == before


def test_list_order_and_read_only_retrieval(api, auth, existing_tasks, task_clock):
    original, foreign, child, _ = existing_tasks
    earlier = [create(api, auth) for _ in range(2)]
    task_clock(1)
    newer = create(api, auth, status="completed")
    # Insert an out-of-order child with a gap, as a later subtask mutation can produce.
    with database.db_session() as db:
        db.execute(
            "INSERT INTO subtasks (id, task_id, title, position) VALUES (%s, %s, %s, %s)",
            (str(uuid4()), original, "Later step", 3),
        )
    before = rows()
    response = api.get(TASKS, headers=auth)
    assert response.status_code == 200
    items = response.json()["items"]
    assert [item["id"] for item in items] == [newer["id"], *sorted(t["id"] for t in earlier), original]
    assert items[0] == newer
    old_task = items[-1]
    assert [step["position"] for step in old_task["subtasks"]] == [0, 3]
    assert old_task["subtasks"][0]["id"] == child
    assert old_task["subtasks"][0]["completed_at"] == "2026-12-02T10:00:00Z"
    assert old_task["estimated_minutes"] is old_task["completed_at"] is None
    for item in items:
        assert read(api, auth, item["id"]) == item
    assert api.get(TASKS, headers=OTHER_AUTH).json()["items"][0]["id"] == foreign
    assert rows() == before


INVALID_PARENT_FIELDS = [
    {"title": ""}, {"title": " \t\n "}, {"title": "x"}, {"title": "x" * 101},
    {"title": 1}, {"title": None}, {"title": "Ok\x00bad"}, {"description": "x" * 501},
    {"description": 1}, {"description": None}, {"description": "bad\x00text"},
    {"category": "Personal"}, {"category": None}, {"category": []},
    {"priority": "urgent"}, {"priority": None}, {"status": "done"}, {"status": None},
    {"due_date": "2026-02-29"}, {"due_date": "2026-12-1"}, {"due_date": "20261201"},
    {"due_date": "2026-12-11T00:00:00Z"}, {"due_date": 20261211}, {"due_date": ""},
    *[{"estimated_minutes": value} for value in (0, 1441, -1, True, 1.0, "1")],
    *[{key: "hidden value"} for key in (
        "user_id", "owner_id", "id", "created_at", "updated_at", "completed_at",
        "position", "unknown_private_key",
    )],
]


@pytest.mark.parametrize("payload", INVALID_PARENT_FIELDS + [
    {}, [], None, {"subtasks": None}, {"subtasks": "step"},
    {"subtasks": [{"title": "Step"}] * 9},
    {"subtasks": [{"title": "Valid first step"}, {"title": "x"}]},
    *[{"subtasks": [step]} for step in (
        {}, None, "step", {"title": None}, {"title": "x" * 101},
        *[{"title": "Step", key: 2} for key in ("id", "task_id", "user_id", "position", "completed_at")],
        *[{"title": "Step", "estimated_minutes": value} for value in (0, 1441, True, 1.0, "1")],
    )],
])
def test_invalid_create_has_no_side_effects(api, auth, payload):
    if isinstance(payload, dict) and payload:
        payload = {"title": "Prepare showcase", **payload}
    before = rows()
    response = api.post(TASKS, headers=auth, json=payload)
    assert response.status_code == 422, response.text
    assert all(set(error) == {"type", "loc", "msg"} for error in response.json()["detail"])
    assert "hidden value" not in response.text
    assert "unknown_private_key" not in response.text
    assert rows() == before


@pytest.mark.parametrize("payload", INVALID_PARENT_FIELDS + [
    {}, [], None, {"subtasks": []}, {"subtasks": None},
])
def test_invalid_patch_has_no_side_effects(api, auth, existing_tasks, payload):
    before = rows()
    response = api.patch(f"{TASKS}/{existing_tasks[0]}", headers=auth, json=payload)
    assert response.status_code == 422, response.text
    assert "hidden value" not in response.text
    assert rows() == before


def test_validation_rejects_bad_second_step_before_persistence(api, auth, monkeypatch):
    def unexpected_create(*args, **kwargs):
        pytest.fail("Invalid input reached task persistence")

    monkeypatch.setattr(task_store, "create_task", unexpected_create)
    response = api.post(TASKS, headers=auth, json={
        "title": "Prepare showcase",
        "subtasks": [{"title": "First step"}, {"title": "Second step", "estimated_minutes": True}],
    })
    error, = response.json()["detail"]
    assert error["loc"] == ["body", "subtasks", 1, "estimated_minutes"]
    response = api.post(TASKS, headers={**auth, "Content-Type": "application/json"},
                        content='{"title": "private text",')
    assert response.status_code == 422
    assert "private text" not in response.text


def test_partial_updates_keep_omitted_fields_and_only_clear_nullable_fields(
    api, auth, existing_tasks, task_clock,
):
    task_id = existing_tasks[0]
    start = read(api, auth, task_id)
    later = task_clock(2)
    updated = patch(api, auth, task_id, priority="low")
    assert updated == {**start, "priority": "low", "updated_at": later}
    later = task_clock(3)
    updated = patch(api, auth, task_id, title="  Changed title ", category="education",
                    description="New description", estimated_minutes=1)
    assert updated == {
        **start, "title": "Changed title", "category": "education", "priority": "low",
        "description": "New description", "estimated_minutes": 1, "updated_at": later,
    }
    later = task_clock(4)
    cleared = patch(api, auth, task_id, estimated_minutes=None, due_date=None)
    assert cleared == {**updated, "due_date": None, "estimated_minutes": None, "updated_at": later}
    assert patch(api, auth, task_id, due_date="2026-12-12")["due_date"] == "2026-12-12"
    assert api.get(f"{TASKS}/{task_id}", headers=OTHER_AUTH).status_code == 404


def test_concurrent_partial_updates_preserve_both_fields(api, auth):
    task_id = create(api, auth)["id"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        one = pool.submit(patch, api, auth, task_id, description="Concurrent description")
        two = pool.submit(patch, api, auth, task_id, priority="high")
        one.result()
        two.result()
    task = read(api, auth, task_id)
    assert task["description"] == "Concurrent description"
    assert task["priority"] == "high"


@pytest.mark.parametrize("reopen_to", ["pending", "in_progress"])
def test_parent_completion_lifecycle_leaves_child_state_intact(api, auth, task_clock, reopen_to):
    task = create(
        api, auth, status=reopen_to,
        subtasks=[{"title": "Finished child"}, {"title": "Unfinished child"}],
    )
    finished = task_clock(1)
    child_id = task["subtasks"][0]["id"]
    with database.db_session() as db:
        db.execute("UPDATE subtasks SET completed_at = %s WHERE id = %s", (finished, child_id))
    task_id = task["id"]
    task["subtasks"][0]["completed_at"] = finished
    completed = task_clock(2)
    assert patch(api, auth, task_id, status="completed") == {
        **task, "status": "completed", "updated_at": completed, "completed_at": completed,
    }
    repeated_at = task_clock(3)
    repeated = patch(api, auth, task_id, status="completed")
    assert repeated["completed_at"] == completed
    assert repeated["updated_at"] == repeated_at
    assert patch(api, auth, task_id, title="Edited while complete")["completed_at"] == completed
    reopened_at = task_clock(4)
    reopened = patch(api, auth, task_id, status=reopen_to)
    assert reopened["completed_at"] is None
    assert reopened["updated_at"] == reopened_at
    assert reopened["subtasks"] == task["subtasks"]
    recompleted = task_clock(5)
    assert patch(api, auth, task_id, status="completed") == {
        **reopened, "status": "completed", "updated_at": recompleted, "completed_at": recompleted,
    }


def test_delete_cascades_and_preserves_other_records(api, auth, existing_tasks):
    target = create(api, auth, subtasks=[{"title": "First child"}, {"title": "Second child"}])
    before = rows()
    response = api.delete(f"{TASKS}/{target['id']}", headers=auth)
    assert response.status_code == 204
    assert response.content == b""
    assert api.get(f"{TASKS}/{target['id']}", headers=auth).status_code == 404
    assert api.delete(f"{TASKS}/{target['id']}", headers=auth).status_code == 404
    after = rows()
    assert after == {
        **before,
        "tasks": [row for row in before["tasks"] if row[0] != target["id"]],
        "subtasks": [row for row in before["subtasks"] if row[1] != target["id"]],
    }
    with database.db_session() as db:
        constraint = db.execute(
            "SELECT confdeltype FROM pg_constraint "
            "WHERE conrelid = 'subtasks'::regclass AND contype = 'f'"
        ).fetchone()
        assert constraint["confdeltype"] == "c"


def test_later_child_insert_failure_rolls_back_and_releases_transaction(
    api, auth, existing_tasks, monkeypatch,
):
    with database.db_session() as db:
        db.execute("""
            CREATE OR REPLACE FUNCTION fail_later_step() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                IF NEW.title = 'Fail this step' AND NEW.position = 1 AND EXISTS (
                    SELECT 1 FROM subtasks WHERE task_id = NEW.task_id AND position = 0
                ) THEN
                    RAISE EXCEPTION 'private database failure';
                END IF;
                RETURN NEW;
            END;
            $$
        """)
        db.execute(
            "CREATE TRIGGER fail_later_step BEFORE INSERT ON subtasks "
            "FOR EACH ROW EXECUTE FUNCTION fail_later_step()"
        )
    before = rows()
    connections = []
    connect = database.connect

    def track_connections():
        db = connect()
        connections.append(db)
        return db

    monkeypatch.setattr(database, "connect", track_connections)
    response = api.post(TASKS, headers=auth, json={
        "title": "Rollback candidate",
        "subtasks": [{"title": "Insert first step"}, {"title": "Fail this step"}],
    })
    assert response.status_code == 500
    assert response.json() == {"detail": "Task database operation failed."}
    assert connections
    for connection in connections:
        with pytest.raises(psycopg.OperationalError, match="closed"):
            connection.execute("SELECT 1")
    assert rows() == before
    with database.db_session() as db:
        db.execute("SELECT 1")
    recovered = create(api, auth, subtasks=[{"title": "Insert after rollback"}])
    assert read(api, auth, recovered["id"]) == recovered


def test_commit_failure_cannot_send_success(api, auth):
    with database.db_session() as db:
        db.execute("""
            CREATE OR REPLACE FUNCTION defer_bad_child() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                IF NEW.title = 'Fail at commit' THEN
                    INSERT INTO subtasks (id, task_id, title, position)
                    VALUES ('fault-id', 'missing-parent', 'Fault step', 0);
                END IF;
                RETURN NEW;
            END;
            $$
        """)
        db.execute(
            "CREATE TRIGGER defer_bad_child AFTER INSERT ON tasks "
            "FOR EACH ROW EXECUTE FUNCTION defer_bad_child()"
        )
    response = api.post(TASKS, headers=auth, json={"title": "Fail at commit"})
    assert response.status_code == 500
    assert response.json() == {"detail": "Task database operation failed."}
    assert rows()["tasks"] == rows()["subtasks"] == []
    create(api, auth)


@pytest.mark.parametrize("method", ["GET", "PATCH", "DELETE"])
def test_malformed_uuid_is_a_safe_validation_error(api, auth, method):
    kwargs = {"json": {"title": "Valid title"}} if method == "PATCH" else {}
    response = api.request(method, f"{TASKS}/private-malformed-id", headers=auth, **kwargs)
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["path", "task_id"]
    assert "private-malformed-id" not in response.text


def test_production_app_routes_breakdown_and_crud_separately(api, auth, fake_provider):
    api.app.dependency_overrides[get_breakdown_service] = lambda: BreakdownService(fake_provider)
    fake_provider.raw = '{"subtasks": [{"title": "Draft the outline", "estimated_minutes": 15}], "warnings": []}'
    assert api.get("/health").status_code == 200
    response = api.post(f"{TASKS}/breakdown", headers=auth, json={"title": "Prepare showcase"})
    assert response.status_code == 200
    assert len(fake_provider.calls) == 1
    assert api.get(TASKS, headers=auth).json() == {"items": []}
    task = create(api, auth, subtasks=response.json()["subtasks"])
    assert read(api, auth, task["id"]) == task
    assert task["subtasks"][0]["title"] == "Draft the outline"
    assert len(fake_provider.calls) == 1


def test_openapi_documents_task_contract(api):
    response = api.get("/openapi.json")
    assert response.status_code == 200
    spec = response.json()
    by_id = f"{TASKS}/{{task_id}}"
    for path, method, success in [
        (TASKS, "get", "200"), (TASKS, "post", "201"), (by_id, "get", "200"),
        (by_id, "patch", "200"), (by_id, "delete", "204"),
    ]:
        operation = spec["paths"][path][method]
        assert operation["security"] == [{"HTTPBearer": []}]
        responses = operation["responses"]
        assert {success, "401", "500"} <= responses.keys()
        if path == by_id:
            assert {"404", "422"} <= responses.keys()
        if method == "delete":
            assert "content" not in responses[success]
        else:
            model = "TaskList" if (path, method) == (TASKS, "get") else "Task"
            assert responses[success]["content"]["application/json"]["schema"]["$ref"].endswith(f"/{model}")
    schemas = spec["components"]["schemas"]
    assert set(schemas["Task"]["required"]) == TASK_FIELDS
    Task.model_validate(schemas["Task"]["examples"][0])
    assert schemas["TaskCreate"]["required"] == ["title"]
    steps = schemas["TaskCreate"]["properties"]["subtasks"]
    assert steps["maxItems"] == 8
    assert steps["default"] == []
    changes = schemas["TaskChanges"]
    assert changes["minProperties"] == 1
    assert changes["additionalProperties"] is False
    assert "required" not in changes
    assert changes["properties"]["title"]["type"] == "string"
    assert {"type": "null"} in changes["properties"]["due_date"]["anyOf"]
    paths = list(spec["paths"])
    assert paths.index(f"{TASKS}/breakdown") < paths.index(by_id)
    assert "post" in spec["paths"][f"{TASKS}/breakdown"]
    assert paths.index(f"{TASKS}/do-next") < paths.index(by_id)
