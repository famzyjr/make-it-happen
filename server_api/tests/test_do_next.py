"""Deterministic, owner-scoped and read-only Do-Next endpoint tests."""

from datetime import date, datetime, timezone
from uuid import uuid4

import pytest

from app import database
from app.do_next import SubtaskState, TaskState, rank_recommendations
from app.routers.do_next import get_do_next_clock
from app.security import hash_session_token

LOCAL_DATE = date(2026, 12, 8)
FIXED_NOW = datetime(2026, 12, 8, 12, 0, tzinfo=timezone.utc)


def insert_task(
    db,
    *,
    owner=1,
    task_id=None,
    title="Test task",
    due_date=None,
    priority="medium",
    status="pending",
    created_at="2026-12-01T09:00:00+00:00",
    updated_at="2026-12-01T09:00:00+00:00",
    completed_at=None,
):
    task_id = task_id or str(uuid4())
    db.execute(
        """INSERT INTO tasks
        (id,user_id,title,description,priority,status,due_date,created_at,updated_at,completed_at)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (
            task_id,
            owner,
            title,
            "",
            priority,
            status,
            due_date,
            created_at,
            updated_at,
            completed_at,
        ),
    )
    db.commit()
    return task_id


def insert_subtask(
    db,
    task_id,
    *,
    subtask_id=None,
    title="Test step",
    position=0,
    completed_at=None,
    estimated_minutes=None,
):
    subtask_id = subtask_id or str(uuid4())
    db.execute(
        """INSERT INTO subtasks
        (id,task_id,title,estimated_minutes,position,completed_at)
        VALUES (%s,%s,%s,%s,%s,%s)""",
        (subtask_id, task_id, title, estimated_minutes, position, completed_at),
    )
    db.commit()
    return subtask_id


@pytest.fixture
def do_next(api, test_app):
    """Authenticated app client with a controllable UTC clock."""
    clock_state = {"now": FIXED_NOW}
    test_app.dependency_overrides[get_do_next_clock] = lambda: lambda: clock_state["now"]
    return api, clock_state


def request_items(do_next, *, token="synthetic-token-1", timezone_name="UTC"):
    client, _ = do_next
    response = client.get(
        "/api/tasks/do-next",
        params={"timezone": timezone_name},
        headers={"Authorization": f"Bearer {token}"},
    )
    return response


def ranked_ids(response):
    assert response.status_code == 200, response.text
    return [item["task_id"] for item in response.json()["items"]]


def test_missing_invalid_expired_and_revoked_sessions_are_unauthorized(api, db):
    assert api.get("/api/tasks/do-next", params={"timezone": "UTC"}).status_code == 401
    assert api.get(
        "/api/tasks/do-next",
        params={"timezone": "UTC"},
        headers={"Authorization": "Bearer invalid"},
    ).status_code == 401
    assert api.get(
        "/api/tasks/do-next",
        params={"timezone": "UTC"},
        headers={"Authorization": "Bearer expired-token"},
    ).status_code == 401
    db.execute(
        "DELETE FROM sessions WHERE token_hash = %s",
        (hash_session_token("synthetic-token-1"),),
    )
    db.commit()
    assert api.get(
        "/api/tasks/do-next",
        params={"timezone": "UTC"},
        headers={"Authorization": "Bearer synthetic-token-1"},
    ).status_code == 401


def test_authenticated_user_gets_only_their_tasks_and_subtasks(do_next, db):
    own = insert_task(db, owner=1, task_id="own-task", title="Owned task")
    foreign = insert_task(db, owner=2, task_id="foreign-task", title="Foreign task")
    own_step = insert_subtask(db, own, subtask_id="own-step", title="Own step")
    insert_subtask(db, foreign, subtask_id="foreign-step", title="Foreign step")

    response = request_items(do_next)
    assert response.json() == {
        "items": [
            {
                "task_id": own,
                "title": "Owned task",
                "reason": "No deadline. Medium priority.",
                "next_subtask": {
                    "id": own_step,
                    "title": "Own step",
                    "estimated_minutes": None,
                },
            }
        ]
    }
    other = request_items(do_next, token="synthetic-token-2")
    assert [item["task_id"] for item in other.json()["items"]] == [foreign]
    assert "foreign-step" in str(other.json())
    assert "own-task" not in str(other.json())


def test_timezone_is_required_and_invalid_identifiers_are_422(api):
    assert api.get(
        "/api/tasks/do-next",
        headers={"Authorization": "Bearer synthetic-token-1"},
    ).status_code == 422
    assert api.get(
        "/api/tasks/do-next",
        params={"timezone": "Mars/Olympus_Mons"},
        headers={"Authorization": "Bearer synthetic-token-1"},
    ).status_code == 422


@pytest.mark.parametrize("timezone_name", [
    "", "/Africa/Lagos", "../UTC", "Africa/\x00Lagos", "Africa/" + "x" * 400,
    "localtime", "posixrules", "posix/Africa/Lagos", "right/Africa/Lagos",
])
def test_malformed_and_system_only_timezone_keys_are_rejected(do_next, timezone_name):
    response = request_items(do_next, timezone_name=timezone_name)
    assert response.status_code == 422
    if timezone_name:
        assert response.json() == {"detail": "timezone must be a valid IANA timezone identifier."}


@pytest.mark.parametrize("timezone_name", ["Africa/Lagos", "UTC", "America/New_York"])
def test_supported_iana_timezones_are_accepted(do_next, timezone_name):
    response = request_items(do_next, timezone_name=timezone_name)
    assert response.status_code == 200
    assert response.json() == {"items": []}


def test_same_utc_instant_uses_the_supplied_local_calendar_date(do_next, db):
    task_id = insert_task(
        db, task_id="midnight-task", due_date="2026-12-07", priority="low"
    )
    client, clock_state = do_next
    clock_state["now"] = datetime(2026, 12, 8, 0, 30, tzinfo=timezone.utc)

    lagos = request_items(do_next, timezone_name="Africa/Lagos").json()["items"][0]
    new_york = request_items(do_next, timezone_name="America/New_York").json()["items"][0]
    assert lagos["task_id"] == new_york["task_id"] == task_id
    assert lagos["reason"].startswith("Overdue since 7 Dec.")
    assert new_york["reason"].startswith("Due today.")
    assert client.get("/openapi.json").status_code == 200


@pytest.mark.parametrize("now,reason", [
    (datetime(2026, 3, 9, 3, 59, tzinfo=timezone.utc), "Due today. Medium priority."),
    (datetime(2026, 3, 9, 4, 0, tzinfo=timezone.utc), "Overdue since 8 Mar. Medium priority."),
])
def test_new_york_midnight_after_daylight_saving_transition(do_next, db, now, reason):
    task = insert_task(db, due_date="2026-03-08")
    _, clock_state = do_next
    clock_state["now"] = now
    response = request_items(do_next, timezone_name="America/New_York")
    assert ranked_ids(response) == [task]
    assert response.json()["items"][0]["reason"] == reason


def test_deadline_bucket_and_earliest_date_precede_priority():
    tasks = [
        TaskState(
            "undated-high", "u", None, "high", "pending",
            datetime(2026, 1, 1, tzinfo=timezone.utc),
        ),
        TaskState(
            "future-late-high", "f", date(2026, 12, 20), "high", "pending",
            datetime(2026, 1, 1, tzinfo=timezone.utc),
        ),
        TaskState(
            "today-high", "t", LOCAL_DATE, "high", "pending",
            datetime(2026, 1, 1, tzinfo=timezone.utc),
        ),
        TaskState(
            "overdue-late-high", "ol", date(2026, 12, 7), "high", "pending",
            datetime(2026, 1, 1, tzinfo=timezone.utc),
        ),
        TaskState(
            "future-early-low", "fe", date(2026, 12, 9), "low", "pending",
            datetime(2026, 1, 1, tzinfo=timezone.utc),
        ),
        TaskState(
            "overdue-early-low", "oe", date(2026, 12, 1), "low", "pending",
            datetime(2026, 1, 1, tzinfo=timezone.utc),
        ),
    ]
    ids = [item.task_id for item in rank_recommendations(tasks, LOCAL_DATE, limit=10)]
    assert ids == [
        "overdue-early-low",
        "overdue-late-high",
        "today-high",
        "future-early-low",
        "future-late-high",
        "undated-high",
    ]


def test_high_medium_low_priority_order_and_priority_beats_started(do_next, db):
    high = insert_task(db, task_id="a-high", priority="high")
    medium = insert_task(db, task_id="b-medium", priority="medium")
    low = insert_task(db, task_id="c-low", priority="low")
    started_medium = insert_task(db, task_id="z-started-medium", priority="medium")
    insert_subtask(db, started_medium, completed_at="2026-12-01T10:00:00Z")

    ids = ranked_ids(request_items(do_next))
    assert ids == [high, started_medium, medium]
    assert low not in ids


def test_started_state_in_progress_or_completed_child_beats_untouched(do_next, db):
    in_progress = insert_task(db, task_id="a-progress", status="in_progress")
    completed_child = insert_task(db, task_id="b-child-done")
    incomplete_child = insert_task(db, task_id="c-child-open")
    insert_subtask(db, completed_child, completed_at="2026-12-01T12:00:00Z")
    insert_subtask(db, incomplete_child, completed_at=None)

    ids = ranked_ids(request_items(do_next))
    assert ids.index(in_progress) < ids.index(completed_child)
    assert ids.index(completed_child) < ids.index(incomplete_child)


def test_progress_does_not_override_earlier_deadline_category(do_next, db):
    today_started = insert_task(
        db, task_id="a-today", due_date="2026-12-08", status="in_progress",
        priority="high",
    )
    overdue_untouched = insert_task(db, task_id="z-overdue", due_date="2026-12-07", priority="low")
    ids = ranked_ids(request_items(do_next))
    assert ids.index(overdue_untouched) < ids.index(today_started)


def test_higher_priority_beats_started_state_when_deadline_ties(do_next, db):
    high_pending = insert_task(db, task_id="a-high", priority="high")
    medium_started = insert_task(db, task_id="z-medium", priority="medium")
    insert_subtask(db, medium_started, completed_at="2026-12-01T12:00:00Z")
    assert ranked_ids(request_items(do_next)) == [high_pending, medium_started]


def test_created_at_uses_oldest_utc_instant_then_ascending_id(do_next, db):
    older = insert_task(db, task_id="a-older", created_at="2026-12-01T15:00:00+02:00")
    later = insert_task(db, task_id="z-later", created_at="2026-12-01T13:30:00Z")
    tie_b = insert_task(db, task_id="tie-b", created_at="2026-12-01T14:00:00Z")
    tie_a = insert_task(db, task_id="tie-a", created_at="2026-12-01T09:00:00-05:00")
    assert ranked_ids(request_items(do_next)) == [older, later, tie_a]
    assert tie_b not in ranked_ids(request_items(do_next))


def test_insertion_order_does_not_change_ranking_and_repeated_requests_match(do_next, db):
    ids = ["task-c", "task-a", "task-b"]
    for task_id in ids:
        insert_task(db, task_id=task_id)
    first = request_items(do_next).json()
    second = request_items(do_next).json()
    assert [item["task_id"] for item in first["items"]] == ["task-a", "task-b", "task-c"]
    assert first == second


def test_first_incomplete_subtask_skips_completed_and_uses_lowest_position(do_next, db):
    task_id = insert_task(db, task_id="steps-task")
    insert_subtask(
        db, task_id, subtask_id="position-0", position=0,
        completed_at="2026-12-01T00:00:00Z",
    )
    insert_subtask(
        db, task_id, subtask_id="position-8", position=8,
        title="Later gap", estimated_minutes=None,
    )
    insert_subtask(
        db, task_id, subtask_id="position-4", position=4,
        title="First open", estimated_minutes=15,
    )
    response = request_items(do_next).json()["items"][0]
    assert response["next_subtask"] == {
        "id": "position-4",
        "title": "First open",
        "estimated_minutes": 15,
    }


def test_null_when_no_subtasks_or_every_subtask_is_complete(do_next, db):
    no_steps = insert_task(db, task_id="no-steps")
    all_done = insert_task(db, task_id="all-done")
    insert_subtask(db, all_done, completed_at="2026-12-01T00:00:00Z")
    response = request_items(do_next).json()["items"]
    assert {item["task_id"]: item["next_subtask"] for item in response} == {
        no_steps: None,
        all_done: None,
    }


def test_completed_parent_is_excluded_even_when_children_are_incomplete(do_next, db):
    completed = insert_task(
        db, task_id="completed-parent", status="completed",
        completed_at="2026-12-01T00:00:00Z",
    )
    insert_subtask(db, completed)
    eligible = insert_task(db, task_id="eligible-parent")
    assert ranked_ids(request_items(do_next)) == [eligible]


@pytest.mark.parametrize("count", [0, 1, 2, 3, 5])
def test_empty_and_bounded_recommendation_counts(do_next, db, count):
    inserted = []
    for index in range(count):
        inserted.append(insert_task(db, task_id=f"task-{index}"))
    completed = insert_task(db, task_id="completed", status="completed")
    foreign = insert_task(db, owner=2, task_id="foreign")
    result = ranked_ids(request_items(do_next))
    assert len(result) == min(count, 3)
    assert set(result) == set(inserted[:3])
    assert completed not in result and foreign not in result


def test_approved_december_eighth_scenario(do_next, db):
    overdue = insert_task(
        db, task_id="overdue", title="Overdue", due_date="2026-12-07",
        priority="low",
    )
    today = insert_task(
        db, task_id="today", title="Today", due_date="2026-12-08",
        priority="medium",
    )
    undated_a = insert_task(
        db, task_id="undated-a", title="Undated A", priority="high",
        created_at="2026-12-01T08:00:00Z",
    )
    undated_b = insert_task(
        db, task_id="undated-b", title="Undated B", priority="high",
        created_at="2026-12-01T09:00:00Z",
    )
    completed = insert_task(db, task_id="complete", status="completed")
    foreign = insert_task(db, owner=2, task_id="foreign")
    insert_subtask(
        db, today, subtask_id="done-first", title="Done first", position=0,
        completed_at="2026-12-07T10:00:00Z",
    )
    insert_subtask(
        db, today, subtask_id="open-later", title="Open later", position=1,
        estimated_minutes=15,
    )

    response = request_items(do_next).json()["items"]
    assert [item["task_id"] for item in response] == [overdue, today, undated_a]
    assert response[0]["reason"] == "Overdue since 7 Dec. Low priority."
    assert response[1]["reason"] == "Due today. Medium priority. Already started."
    assert response[1]["next_subtask"] == {
        "id": "open-later",
        "title": "Open later",
        "estimated_minutes": 15,
    }
    assert response[2]["reason"] == "No deadline. High priority."
    assert completed not in [item["task_id"] for item in response]
    assert foreign not in [item["task_id"] for item in response]
    assert undated_b not in [item["task_id"] for item in response]


def test_explanations_for_deadline_buckets_and_progress_are_true(do_next, db):
    overdue = insert_task(db, task_id="overdue-reason", due_date="2026-12-07", priority="high")
    today = insert_task(db, task_id="today-reason", due_date="2026-12-08", priority="medium")
    future = insert_task(db, task_id="future-reason", due_date="2026-12-15", priority="low")
    undated = insert_task(db, task_id="undated-reason", priority="high")
    insert_subtask(db, undated, completed_at="2026-12-01T00:00:00Z")
    result = {item["task_id"]: item["reason"] for item in request_items(do_next).json()["items"]}
    assert result == {
        overdue: "Overdue since 7 Dec. High priority.",
        today: "Due today. Medium priority.",
        future: "Due 15 Dec. Low priority.",
    }


def test_response_contains_only_contract_fields_and_openapi_has_required_timezone(
    do_next, db, test_app
):
    insert_task(db, task_id="contract-task")
    item = request_items(do_next).json()["items"][0]
    assert set(item) == {"task_id", "title", "reason", "next_subtask"}
    assert set(item["next_subtask"] or {}) <= {"id", "title", "estimated_minutes"}

    operation = test_app.openapi()["paths"]["/api/tasks/do-next"]["get"]
    parameters = {parameter["name"]: parameter for parameter in operation["parameters"]}
    assert parameters["timezone"]["required"] is True
    assert parameters["timezone"]["in"] == "query"
    assert "200" in operation["responses"]
    assert "401" in operation["responses"] and "422" in operation["responses"]
    assert operation["security"] == [{"HTTPBearer": []}]
    schemas = test_app.openapi()["components"]["schemas"]
    assert schemas["DoNextResponse"]["properties"]["items"]["maxItems"] == 3



def test_endpoint_is_registered_in_assembled_app_and_dispatches(do_next, test_app):
    assert "/api/tasks/do-next" in test_app.openapi()["paths"]
    assert ranked_ids(request_items(do_next)) == []


def _table_snapshot(db):
    snapshot = {}
    for table in ("users", "sessions", "tasks", "subtasks"):
        rows = db.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall()
        snapshot[table] = [tuple(row.values()) for row in rows]
    return snapshot


def test_request_is_read_only_and_does_not_call_ai(do_next, db, fake_provider):
    task = insert_task(db, task_id="read-only")
    insert_subtask(db, task, subtask_id="read-only-step")
    before = _table_snapshot(db)
    assert request_items(do_next).status_code == 200
    after = _table_snapshot(db)
    assert after == before
    assert fake_provider.calls == []


def test_literal_route_precedes_dynamic_task_get_route(test_app):
    registered = []

    def collect(routes):
        for route in routes:
            nested_router = getattr(route, "original_router", None)
            if nested_router is not None:
                collect(nested_router.routes)
            else:
                registered.append(getattr(route, "path", ""))

    collect(test_app.routes)
    literal_paths = [
        path for path in registered if path.rstrip("/").endswith("/tasks/do-next")
    ]
    assert literal_paths
    literal_index = registered.index(literal_paths[0])
    dynamic_indices = [
        index
        for index, path in enumerate(registered)
        if path.rstrip("/").endswith("/tasks/{task_id}")
        or path.rstrip("/") == "/{task_id}"
    ]
    assert dynamic_indices and literal_index < min(dynamic_indices)
