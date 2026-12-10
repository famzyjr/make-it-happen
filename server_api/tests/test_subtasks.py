"""Subtask mutation tests through the assembled application and production PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

import psycopg
import pytest

from app import database, task_store
from app.ai.breakdown import BreakdownService
from app.routers.task_breakdown import get_breakdown_service
from test_tasks import OTHER_AUTH, TASKS, create, patch, read, rows, task_clock

CAPACITY_ERROR = {
    "detail": "A task can have at most 8 subtasks.",
    "code": "subtask_capacity_exceeded",
}
DATABASE_ERROR = {"detail": "Task database operation failed."}


def subtask_path(task_id, subtask_id=None):
    path = f"{TASKS}/{task_id}/subtasks"
    return path if subtask_id is None else f"{path}/{subtask_id}"


def steps(count):
    return [{"title": f"Existing step {index}"} for index in range(count)]


def mutate(api, auth, method, task_id, subtask_id=None):
    payloads = {"POST": {"subtasks": [{"title": "New step"}]}, "PATCH": {"completed": True}}
    kwargs = {"json": payloads[method]} if method in payloads else {}
    return api.request(method, subtask_path(task_id, subtask_id), headers=auth, **kwargs)


@pytest.mark.parametrize("method", ["POST", "PATCH", "DELETE"])
@pytest.mark.parametrize("session", [None, "invalid", "expired-token", "revoked"])
def test_mutations_require_valid_bearer(api, auth, method, session):
    task = create(api, auth, subtasks=steps(1))
    if session == "revoked":
        assert api.post("/api/auth/logout", headers=OTHER_AUTH).status_code == 204
        session = "synthetic-token-2"
    before = rows()
    headers = {"Authorization": f"Bearer {session}"} if session else {}
    step_id = None if method == "POST" else task["subtasks"][0]["id"]
    response = mutate(api, headers, method, task["id"], step_id)
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json() == {"detail": "Invalid or expired session"}
    assert rows() == before


@pytest.mark.parametrize("method", ["POST", "PATCH", "DELETE"])
def test_missing_or_foreign_parent_and_wrong_step_share_safe_errors(api, auth, method):
    owned, sibling = [create(api, auth, subtasks=steps(1)) for _ in range(2)]
    foreign = create(api, OTHER_AUTH, subtasks=steps(8))
    foreign_step = foreign["subtasks"][0]["id"]
    before = rows()
    if method == "POST":
        targets = [(uuid4(), None), (foreign["id"], None)]
        detail = "Task not found."
    else:
        owned_step = owned["subtasks"][0]["id"]
        targets = [
            (uuid4(), owned_step), (foreign["id"], foreign_step), (owned["id"], uuid4()),
            (owned["id"], foreign_step), (sibling["id"], owned_step),
        ]
        detail = "Task or subtask not found."
    for task_id, step_id in targets:
        response = mutate(api, auth, method, task_id, step_id)
        assert response.status_code == 404
        assert response.json() == {"detail": detail}
    assert rows() == before


@pytest.mark.parametrize("method,identifier", [
    ("POST", "task_id"), ("PATCH", "task_id"), ("DELETE", "task_id"),
    ("PATCH", "subtask_id"), ("DELETE", "subtask_id"),
])
def test_uuid_validation_is_sanitized(api, auth, method, identifier):
    ids = {"task_id": uuid4(), "subtask_id": None if method == "POST" else uuid4()}
    ids[identifier] = "private-invalid-uuid"
    response = mutate(api, auth, method, **ids)
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["path", identifier]
    assert "private-invalid-uuid" not in response.text


INVALID_TITLES = [None, 2, " ", "x", "x" * 101, "Valid\x00private"]
INVALID_ESTIMATES = [0, -1, 1441, "15", 15.0, True, []]
FORBIDDEN_FIELDS = (
    "id", "task_id", "user_id", "owner", "owner_id", "position",
    "created_at", "updated_at", "completed_at", "status", "private-key",
)


@pytest.mark.parametrize("payload", [
    None, [], {}, {"subtasks": None}, {"subtasks": []}, {"subtasks": {}}, {"subtasks": "Steps"},
    {"subtasks": steps(9)}, {"subtasks": [None]}, {"subtasks": ["Step"]}, {"subtasks": [{}]},
    {"subtasks": steps(1), "owner": "private-value"},
    *[{"subtasks": [{"title": value}]} for value in INVALID_TITLES],
    *[{"subtasks": [{"title": "Step", "estimated_minutes": value}]} for value in INVALID_ESTIMATES],
    *[{"subtasks": [{"title": "Step", key: "private-value"}]} for key in (*FORBIDDEN_FIELDS, "completed")],
])
def test_invalid_append_is_sanitized_and_leaves_state_intact(api, auth, payload):
    task = create(api, auth, subtasks=steps(1))
    before = rows()
    response = api.post(subtask_path(task["id"]), headers=auth, json=payload)
    assert response.status_code == 422, response.text
    assert all(set(error) == {"loc", "type", "msg"} for error in response.json()["detail"])
    assert "private" not in response.text
    assert rows() == before


def test_invalid_second_step_never_reaches_persistence(api, auth, monkeypatch):
    task = create(api, auth, subtasks=steps(1))
    before = rows()

    def unexpected_append(*args):
        pytest.fail("An invalid batch reached persistence")

    monkeypatch.setattr(task_store, "append_subtasks", unexpected_append)
    response = api.post(subtask_path(task["id"]), headers=auth, json={
        "subtasks": [{"title": "First valid step"}, {"title": "Second step", "estimated_minutes": True}],
    })
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "subtasks", 1, "estimated_minutes"]
    assert rows() == before


@pytest.mark.parametrize("payload", [
    None, [], {},
    *[{"title": value} for value in INVALID_TITLES],
    *[{"estimated_minutes": value} for value in INVALID_ESTIMATES],
    *[{"completed": value} for value in (None, "true", "false", 0, 1, 1.0, [])],
    *[{"title": "Valid step", key: "private-value"} for key in FORBIDDEN_FIELDS],
    {"subtasks": []},
])
def test_invalid_patch_is_sanitized_and_leaves_state_intact(api, auth, payload):
    task = create(api, auth, subtasks=steps(1))
    before = rows()
    path = subtask_path(task["id"], task["subtasks"][0]["id"])
    response = api.patch(path, headers=auth, json=payload)
    assert response.status_code == 422, response.text
    assert "private" not in response.text
    assert rows() == before


def test_append_to_completed_parent_creates_ordered_incomplete_steps(api, auth, task_clock):
    original = create(api, auth, status="completed", estimated_minutes=45)
    now = task_clock(1)
    response = api.post(subtask_path(original["id"]), headers=auth, json={"subtasks": [
        {"title": "  Go  ", "estimated_minutes": 1},
        {"title": "x" * 100, "estimated_minutes": 1440},
        {"title": "Explicit null", "estimated_minutes": None},
        {"title": "No estimate"},
    ]})
    assert response.status_code == 201, response.text
    task = response.json()
    assert task == {**original, "updated_at": now, "subtasks": task["subtasks"]}
    assert [step["title"] for step in task["subtasks"]] == ["Go", "x" * 100, "Explicit null", "No estimate"]
    assert [step["position"] for step in task["subtasks"]] == [0, 1, 2, 3]
    assert [step["estimated_minutes"] for step in task["subtasks"]] == [1, 1440, None, None]
    assert all(step["completed_at"] is None for step in task["subtasks"])
    ids = {UUID(step["id"]) for step in task["subtasks"]}
    assert len(ids) == 4 and all(step_id.version == 4 for step_id in ids)
    assert read(api, auth, original["id"]) == task


@pytest.mark.parametrize("existing", [0, 7])
def test_exact_capacity_and_overflow_are_atomic(api, auth, task_clock, existing):
    task = create(api, auth, subtasks=steps(existing))
    path = subtask_path(task["id"])
    if existing == 7:
        before = rows()
        task_clock(1)
        response = api.post(path, headers=auth, json={"subtasks": steps(2)})
        assert response.status_code == 409
        assert response.json() == CAPACITY_ERROR
        assert rows() == before
    now = task_clock(2)
    response = api.post(path, headers=auth, json={"subtasks": steps(8 - existing)})
    assert response.status_code == 201, response.text
    updated = response.json()
    assert updated["updated_at"] == now
    assert updated["subtasks"][:existing] == task["subtasks"]
    assert [step["position"] for step in updated["subtasks"]] == list(range(8))
    before = rows()
    task_clock(3)
    response = api.post(path, headers=auth, json={"subtasks": steps(1)})
    assert response.status_code == 409
    assert response.json() == CAPACITY_ERROR
    assert rows() == before


def synchronize_writers(monkeypatch, store_method):
    """Meet at the production store boundary with two separate connections."""
    operation = getattr(task_store, store_method)
    barrier = Barrier(2)
    connections = []

    def synchronized(db, *args):
        connections.append(db)
        barrier.wait(timeout=4)
        return operation(db, *args)

    monkeypatch.setattr(task_store, store_method, synchronized)
    return connections


@pytest.mark.parametrize("existing,batch_size,final_count", [(7, 1, 8), (5, 2, 7)])
def test_concurrent_append_has_one_winner_and_no_partial_batch(
    api, auth, monkeypatch, existing, batch_size, final_count,
):
    task = create(api, auth, subtasks=steps(existing))
    connections = synchronize_writers(monkeypatch, "append_subtasks")
    path = subtask_path(task["id"])
    batches = [[{"title": f"{label} step {i}"} for i in range(batch_size)] for label in ("Alpha", "Beta")]

    def append(batch):
        return api.post(path, headers=auth, json={"subtasks": batch})

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(append, batches))

    assert len(connections) == 2 and connections[0] is not connections[1]
    assert sorted(response.status_code for response in responses) == [201, 409]
    accepted, = (r for r in responses if r.status_code == 201)
    rejected, = (r for r in responses if r.status_code == 409)
    assert rejected.json() == CAPACITY_ERROR
    final = read(api, auth, task["id"])
    assert final == accepted.json()
    assert final["subtasks"][:existing] == task["subtasks"]
    assert [step["position"] for step in final["subtasks"]] == list(range(final_count))
    assert [step["title"] for step in final["subtasks"][existing:]] == [
        step["title"] for step in batches[responses.index(accepted)]
    ]


def test_ordering_gaps_positions_above_seven_and_reset_when_empty(api, auth, task_clock):
    task = create(api, auth, status="completed", subtasks=steps(8))
    task_id = task["id"]

    def positions(response, status, expected):
        assert response.status_code == status, response.text
        updated = response.json()
        assert [step["position"] for step in updated["subtasks"]] == expected
        assert updated == read(api, auth, task_id)
        return updated

    for offset in range(1, 4):
        deleted = task["subtasks"][1]
        path = subtask_path(task_id, deleted["id"])
        positions_before = [step["position"] for step in task["subtasks"]]
        now = task_clock(offset * 2 - 1)
        remaining = [position for position in positions_before if position != deleted["position"]]
        updated = positions(api.delete(path, headers=auth), 200, remaining)
        assert updated == {
            **task, "updated_at": now,
            "subtasks": [step for step in task["subtasks"] if step != deleted],
        }
        task_clock(offset * 2)
        task = positions(
            api.post(subtask_path(task_id), headers=auth, json={"subtasks": steps(1)}),
            201, [*remaining, positions_before[-1] + 1],
        )
    assert [step["position"] for step in task["subtasks"]] == [0, 4, 5, 6, 7, 8, 9, 10]
    patched = api.patch(subtask_path(task_id, task["subtasks"][3]["id"]), headers=auth, json={"title": "Edit in place"})
    task = positions(patched, 200, [0, 4, 5, 6, 7, 8, 9, 10])
    unrelated = create(api, OTHER_AUTH, subtasks=steps(1))
    for instant, step in enumerate(task["subtasks"], start=7):
        now = task_clock(instant)
        path = subtask_path(task_id, step["id"])
        deleted = api.delete(path, headers=auth)
        assert deleted.status_code == 200
        assert deleted.json()["updated_at"] == now
        assert api.delete(path, headers=auth).status_code == 404
    assert read(api, auth, task_id) == {**task, "updated_at": now, "subtasks": []}
    assert read(api, OTHER_AUTH, unrelated["id"]) == unrelated
    positions(api.post(subtask_path(task_id), headers=auth, json={"subtasks": steps(1)}), 201, [0])


def test_patch_title_estimate_and_completion_are_independent(api, auth, task_clock):
    task = create(api, auth, status="in_progress", estimated_minutes=60, subtasks=[
        {"title": "First step", "estimated_minutes": 15}, {"title": "Second step"},
    ])
    step, sibling = task["subtasks"]
    path = subtask_path(task["id"], step["id"])
    changes = [
        ({"title": "  Refine the first step  "}, {"title": "Refine the first step"}),
        ({"estimated_minutes": 1440}, {"estimated_minutes": 1440}),
        ({"estimated_minutes": None}, {"estimated_minutes": None}),
        ({"completed": True}, {"completed_at": "2026-12-10T08:00:04Z"}),
        ({"completed": True}, {}),
        ({"title": "Completed title edit"}, {"title": "Completed title edit"}),
        ({"completed": False}, {"completed_at": None}),
        ({"completed": False}, {}),
        (
            {"title": "Combined edit", "estimated_minutes": 1, "completed": True},
            {"title": "Combined edit", "estimated_minutes": 1, "completed_at": "2026-12-10T08:00:09Z"},
        ),
    ]
    for instant, (payload, expected_fields) in enumerate(changes, start=1):
        now = task_clock(instant)
        response = api.patch(path, headers=auth, json=payload)
        assert response.status_code == 200, response.text
        step = {**step, **expected_fields}
        expected = {**task, "updated_at": now, "subtasks": [step, sibling]}
        assert response.json() == expected
        assert read(api, auth, task["id"]) == expected


@pytest.mark.parametrize("left,right", [
    ({"title": "Concurrent title"}, {"estimated_minutes": 30}),
    ({"completed": True}, {"completed": False}),
])
def test_concurrent_patch_is_consistent(api, auth, monkeypatch, task_clock, left, right):
    task = create(api, auth, subtasks=steps(1))
    original, = task["subtasks"]
    path = subtask_path(task["id"], original["id"])
    completed_at = task_clock(1)
    connections = synchronize_writers(monkeypatch, "update_subtask")

    def edit(changes):
        response = api.patch(path, headers=auth, json=changes)
        assert response.status_code == 200, response.text
        updated = response.json()
        assert updated == {**task, "updated_at": completed_at, "subtasks": updated["subtasks"]}
        return updated

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = pool.map(edit, (left, right))

    assert len(connections) == 2 and connections[0] is not connections[1]
    final = read(api, auth, task["id"])
    if "completed" in left:
        assert first["subtasks"] == [{**original, "completed_at": completed_at}]
        assert second["subtasks"] == [original]
        assert final in (first, second)
    else:
        assert final["subtasks"] == [{**original, **left, **right}]
        assert final in (first, second)


def test_late_child_insert_failure_rolls_back_and_closes_connections(api, auth, monkeypatch, task_clock):
    task = create(api, auth, subtasks=steps(1))
    path = subtask_path(task["id"])
    before = rows()
    with database.db_session() as db:
        db.execute("""
            CREATE OR REPLACE FUNCTION fail_later_append() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                IF NEW.position = 2 AND NEW.title = 'Second new step' AND EXISTS (
                    SELECT 1 FROM subtasks
                    WHERE task_id = NEW.task_id AND title = 'First new step'
                ) THEN
                    RAISE EXCEPTION 'private insert failure';
                END IF;
                RETURN NEW;
            END;
            $$
        """)
        db.execute(
            "CREATE TRIGGER fail_later_append BEFORE INSERT ON subtasks "
            "FOR EACH ROW EXECUTE FUNCTION fail_later_append()"
        )

    connections = []
    connect = database.connect

    def track_connections():
        connection = connect()
        connections.append(connection)
        return connection

    monkeypatch.setattr(database, "connect", track_connections)
    task_clock(1)
    response = api.post(path, headers=auth, json={
        "subtasks": [{"title": "First new step"}, {"title": "Second new step"}],
    })
    assert response.status_code == 500
    assert response.json() == DATABASE_ERROR
    assert len(connections) == 2
    for connection in connections:
        with pytest.raises(psycopg.OperationalError, match="closed"):
            connection.execute("SELECT 1")
    assert rows() == before
    assert api.post(path, headers=auth, json={"subtasks": steps(1)}).status_code == 201


@pytest.mark.parametrize("method", ["PATCH", "DELETE"])
def test_parent_update_failure_rolls_back_child_write(api, auth, task_clock, method):
    task = create(api, auth, subtasks=steps(1))
    task_id = task["id"]
    step_id = task["subtasks"][0]["id"]
    before = rows()
    with database.db_session() as db:
        db.execute("""
            CREATE OR REPLACE FUNCTION fail_parent_refresh() RETURNS trigger
            LANGUAGE plpgsql AS $$
            BEGIN
                RAISE EXCEPTION 'private timestamp failure';
            END;
            $$
        """)
        db.execute(
            "CREATE TRIGGER fail_parent_refresh AFTER UPDATE OF updated_at ON tasks "
            "FOR EACH ROW EXECUTE FUNCTION fail_parent_refresh()"
        )
    task_clock(1)
    response = mutate(api, auth, method, task_id, step_id)
    assert response.status_code == 500
    assert response.json() == DATABASE_ERROR
    assert rows() == before
    with database.db_session() as db:
        db.execute("DROP TRIGGER fail_parent_refresh ON tasks")
    assert mutate(api, auth, method, task_id, step_id).status_code == 200


def test_append_commit_failure_rolls_back_child_and_parent_timestamp(api, auth, task_clock):
    task = create(api, auth, subtasks=steps(1))
    before = rows()
    with database.db_session() as db:
        db.execute("""
            CREATE OR REPLACE FUNCTION defer_bad_append() RETURNS trigger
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
            "CREATE TRIGGER defer_bad_append AFTER INSERT ON subtasks "
            "FOR EACH ROW EXECUTE FUNCTION defer_bad_append()"
        )
    task_clock(1)
    path = subtask_path(task["id"])
    response = api.post(path, headers=auth, json={"subtasks": [{"title": "Fail at commit"}]})
    assert response.status_code == 500
    assert response.json() == DATABASE_ERROR
    assert rows() == before
    assert api.post(path, headers=auth, json={"subtasks": steps(1)}).status_code == 201


def test_confirmed_ai_workflow_and_parent_completion_independence(api, auth, fake_provider, task_clock):
    api.app.dependency_overrides[get_breakdown_service] = lambda: BreakdownService(fake_provider)
    fake_provider.raw = '{"subtasks":[{"title":"Rehearse the walkthrough","estimated_minutes":20}],"warnings":[]}'
    parent = create(api, auth, subtasks=[{"title": "Draft outline"}])
    task_id = parent["id"]
    result = api.post(f"{TASKS}/breakdown", headers=auth, json={
        "title": parent["title"], "existing_subtasks": ["Draft outline"],
    })
    assert result.status_code == 200
    assert result.json()["subtasks"] == [{"title": "Rehearse the walkthrough", "estimated_minutes": 20}]
    assert read(api, auth, task_id) == parent
    task_clock(1)
    appended = api.post(subtask_path(task_id), headers=auth, json={"subtasks": result.json()["subtasks"]})
    assert appended.status_code == 201
    first, second = appended.json()["subtasks"]
    assert first == parent["subtasks"][0]
    second_path = subtask_path(task_id, second["id"])
    task_clock(2)
    assert api.patch(second_path, headers=auth, json={"title": "Rehearse on a phone"}).status_code == 200
    for seconds, step in enumerate((first, second), start=3):
        now = task_clock(seconds)
        response = api.patch(subtask_path(task_id, step["id"]), headers=auth, json={"completed": True})
        assert response.status_code == 200
        task = response.json()
        assert task["status"] == "pending" and task["completed_at"] is None
        assert task["updated_at"] == now
    completed_at = task_clock(5)
    finished = patch(api, auth, task_id, status="completed")
    assert finished["completed_at"] == completed_at
    assert [step["title"] for step in finished["subtasks"]] == ["Draft outline", "Rehearse on a phone"]
    assert all(step["completed_at"] for step in finished["subtasks"])
    assert read(api, auth, task_id) == finished
    now = task_clock(6)
    reopened = api.patch(second_path, headers=auth, json={"completed": False})
    assert reopened.status_code == 200
    assert reopened.json() == {
        **finished, "updated_at": now,
        "subtasks": [finished["subtasks"][0], {**finished["subtasks"][1], "completed_at": None}],
    }
    now = task_clock(7)
    deleted = api.delete(second_path, headers=auth)
    assert deleted.status_code == 200
    assert read(api, auth, task_id) == deleted.json() == {
        **finished, "updated_at": now, "subtasks": finished["subtasks"][:1],
    }
    assert len(fake_provider.calls) == 1


def test_startup_and_openapi_subtask_contract(api):
    assert api.get("/health").status_code == 200
    response = api.get("/openapi.json")
    assert response.status_code == 200
    spec = response.json()
    schemas = spec["components"]["schemas"]
    collection = subtask_path("{task_id}")
    item = subtask_path("{task_id}", "{subtask_id}")
    for method, path, status, request_model in [
        ("post", collection, "201", "SubtaskAppend"),
        ("patch", item, "200", "SubtaskChanges"),
        ("delete", item, "200", None),
    ]:
        operation = spec["paths"][path][method]
        assert operation["security"] == [{"HTTPBearer": []}]
        assert all(parameter["schema"]["format"] == "uuid" for parameter in operation["parameters"])
        responses = operation["responses"]
        assert {status, "401", "404", "422", "500"} <= responses.keys()
        assert ("409" in responses) == (method == "post")
        success_schema = responses[status]["content"]["application/json"]["schema"]
        assert success_schema["$ref"] == "#/components/schemas/Task"
        if request_model:
            request = operation["requestBody"]
            assert request["required"] is True
            assert request["content"]["application/json"]["schema"]["$ref"] == f"#/components/schemas/{request_model}"
        else:
            assert "requestBody" not in operation

    conflict = spec["paths"][collection]["post"]["responses"]["409"]["content"]["application/json"]
    assert conflict["example"] == CAPACITY_ERROR
    append = schemas["SubtaskAppend"]
    assert append["required"] == ["subtasks"] and append["additionalProperties"] is False
    items = append["properties"]["subtasks"]
    assert (items["minItems"], items["maxItems"]) == (1, 8)
    assert items["items"]["$ref"] == "#/components/schemas/SubtaskCreate"
    patch_schema = schemas["SubtaskChanges"]
    assert patch_schema["minProperties"] == 1 and patch_schema["additionalProperties"] is False
    fields = patch_schema["properties"]
    assert set(fields) == {"title", "estimated_minutes", "completed"}
    assert fields["title"]["type"] == "string"
    assert fields["completed"]["type"] == "boolean"
    assert {"type": "null"} in fields["estimated_minutes"]["anyOf"]
