"""Owner-scoped schedule behavior against the disposable PostgreSQL database."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from time import monotonic
from typing import Any, cast
from uuid import uuid4

from psycopg import sql

from app import database, schedule_store
from app.schedule_schemas import ScheduleCreate


BASE = {
    "title": "Focus session",
    "date": "2035-04-12",
    "start_time": "09:00",
    "end_time": "10:00",
    "category": "Work",
}
SECOND_AUTH = {"Authorization": "Bearer synthetic-token-2"}


def payload(**changes):
    return {**BASE, **changes}


def post_schedule(api, body, headers=None):
    return api.post("/api/schedules", json=body, headers=headers or {"Authorization": "Bearer synthetic-token-1"})


def saved_count():
    with database.db_session() as db:
        row = cast(dict[str, Any], db.execute("SELECT count(*) AS count FROM schedules").fetchone())
        return row["count"]


def seed_schedule(owner=1, **changes):
    values = payload(**changes)
    schedule_id = str(uuid4())
    with database.db_session() as db:
        db.execute(
            """INSERT INTO schedules
            (id, user_id, title, date, start_time, end_time, category, source, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (schedule_id, owner, values["title"], values["date"],
             values["start_time"], values["end_time"], values["category"],
             "Manual", "2035-04-01T00:00:00+00:00"),
        )
    return schedule_id


def run_together(api, calls):
    barrier = Barrier(len(calls))

    def invoke(call):
        barrier.wait(timeout=10)
        return call()

    with ThreadPoolExecutor(max_workers=len(calls)) as executor:
        futures = [executor.submit(invoke, call) for call in calls]
        return [future.result(timeout=15) for future in futures]


def test_schedule_crud_lifecycle_and_bulk_delete(api, auth):
    created = post_schedule(api, payload(), auth)
    assert created.status_code == 201
    schedule = created.json()

    assert api.get("/api/schedules", headers=auth).json() == {"items": [schedule]}
    assert api.get(f"/api/schedules/{schedule['id']}", headers=auth).json() == schedule

    updated = api.patch(
        f"/api/schedules/{schedule['id']}",
        json={"title": "Updated focus session", "start_time": "10:00", "end_time": "11:00"},
        headers=auth,
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Updated focus session"
    assert updated.json()["start_time"] == "10:00"

    second = post_schedule(api, payload(start_time="11:00", end_time="12:00"), auth)
    assert second.status_code == 201
    cleared = api.delete("/api/schedules", headers=auth)
    assert cleared.status_code == 200
    assert cleared.json() == {"deleted_count": 2}
    assert api.get("/api/schedules", headers=auth).json() == {"items": []}


def test_individual_delete_and_foreign_ids_are_non_disclosing(api, auth):
    schedule_id = seed_schedule(owner=1)
    path = f"/api/schedules/{schedule_id}"

    assert api.get(path, headers=SECOND_AUTH).status_code == 404
    assert api.patch(path, json={"title": "Attempted foreign edit"}, headers=SECOND_AUTH).status_code == 404
    assert api.delete(path, headers=SECOND_AUTH).status_code == 404
    assert api.get(path, headers=auth).status_code == 200
    assert api.delete(path, headers=auth).status_code == 204
    assert api.get(path, headers=auth).status_code == 404


def test_bulk_delete_is_account_scoped(api, auth):
    seed_schedule(owner=1)
    other_id = seed_schedule(owner=2, title="Other owner's block")

    response = api.delete("/api/schedules", headers=auth)
    assert response.status_code == 200
    assert response.json() == {"deleted_count": 1}
    assert api.get(f"/api/schedules/{other_id}", headers=SECOND_AUTH).status_code == 200
    assert saved_count() == 1


def test_manual_conflicts_rejected_and_adjacent_blocks_allowed(api, auth):
    first = post_schedule(api, payload(), auth)
    assert first.status_code == 201

    adjacent = post_schedule(api, payload(start_time="10:00", end_time="11:00"), auth)
    assert adjacent.status_code == 201

    overlap = post_schedule(api, payload(start_time="09:30", end_time="10:30"), auth)
    assert overlap.status_code == 409
    body = overlap.json()
    assert body == {
        "detail": "The requested schedule overlaps another calendar block.",
        "code": "schedule_conflict",
        "conflicts": [{
            "schedule_id": first.json()["id"],
            "item_index": 0,
            "conflicting_item_index": None,
            "date": "2035-04-12",
            "start_time": "09:00",
            "end_time": "10:00",
        }],
    }
    assert "Focus session" not in overlap.text
    assert saved_count() == 2


def test_batch_conflict_with_saved_block_rolls_back_and_adjacency_succeeds(api, auth):
    seed_schedule()
    conflict = api.post(
        "/api/schedules/batch",
        json={"items": [payload(title="Batch A", start_time="10:00", end_time="11:00"),
                         payload(title="Batch B", start_time="09:30", end_time="10:30")]},
        headers=auth,
    )
    assert conflict.status_code == 409
    assert conflict.json()["code"] == "schedule_conflict"
    assert saved_count() == 1

    adjacent = api.post(
        "/api/schedules/batch",
        json={"items": [payload(title="Adjacent", start_time="10:00", end_time="11:00")]},
        headers=auth,
    )
    assert adjacent.status_code == 201
    assert len(adjacent.json()["items"]) == 1
    assert saved_count() == 2


def test_conflicts_within_batch_are_rejected_before_any_insert(api, auth):
    response = api.post(
        "/api/schedules/batch",
        json={"items": [
            payload(title="First proposal", start_time="09:00", end_time="10:00"),
            payload(title="Second proposal", start_time="09:30", end_time="10:30"),
        ]},
        headers=auth,
    )
    assert response.status_code == 409
    assert response.json()["code"] == "schedule_conflict"
    assert response.json()["conflicts"][0]["item_index"] == 1
    assert response.json()["conflicts"][0]["conflicting_item_index"] == 0
    assert saved_count() == 0


def test_update_conflicts_exclude_self_and_non_time_edits_preserve_legacy_overlap(api, auth):
    first = seed_schedule(start_time="09:00", end_time="10:00")
    seed_schedule(title="Historical overlap", start_time="09:30", end_time="10:30")

    title_change = api.patch(
        f"/api/schedules/{first}", json={"title": "Legacy block renamed"}, headers=auth
    )
    assert title_change.status_code == 200
    assert title_change.json()["title"] == "Legacy block renamed"

    unchanged_interval = api.patch(
        f"/api/schedules/{first}",
        json={"date": "2035-04-12", "start_time": "09:00", "end_time": "10:00"},
        headers=auth,
    )
    assert unchanged_interval.status_code == 200

    changed_into_conflict = api.patch(
        f"/api/schedules/{first}",
        json={"start_time": "09:45", "end_time": "10:15"},
        headers=auth,
    )
    assert changed_into_conflict.status_code == 409
    assert changed_into_conflict.json()["code"] == "schedule_conflict"
    assert saved_count() == 2


def test_historical_overlaps_are_preserved_and_deletable(api, auth):
    first = seed_schedule(start_time="09:00", end_time="10:00")
    second = seed_schedule(title="Legacy second", start_time="09:30", end_time="10:30")

    listed = api.get("/api/schedules", headers=auth).json()["items"]
    assert {item["id"] for item in listed} == {first, second}
    assert post_schedule(api, payload(title="New conflict", start_time="09:45", end_time="10:15"), auth).status_code == 409
    assert api.patch(f"/api/schedules/{first}", json={"title": "Edited legacy"}, headers=auth).status_code == 200
    assert api.delete(f"/api/schedules/{first}", headers=auth).status_code == 204
    assert api.get(f"/api/schedules/{second}", headers=auth).status_code == 200
    assert saved_count() == 1


def test_repeated_batch_approval_returns_conflict_without_duplicates(api, auth):
    body = {"items": [payload(title="Approved once")]}
    first = api.post("/api/schedules/batch", json=body, headers=auth)
    second = api.post("/api/schedules/batch", json=body, headers=auth)

    assert first.status_code == 201
    assert second.status_code == 409
    assert second.json()["code"] == "schedule_conflict"
    assert saved_count() == 1


def test_concurrent_batch_approvals_serialize_on_owner(api, auth):
    calls = [
        lambda i=i: api.post("/api/schedules/batch", json={"items": [payload(title=f"Proposal {i}")]}, headers=auth)
        for i in range(2)
    ]
    responses = run_together(api, calls)
    assert sorted(response.status_code for response in responses) == [201, 409]
    assert saved_count() == 1


def test_concurrent_manual_and_batch_creation_have_one_winner(api, auth):
    calls = [
        lambda: post_schedule(api, payload(title="Manual winner"), auth),
        lambda: api.post("/api/schedules/batch", json={"items": [payload(title="Batch contender")]}, headers=auth),
    ]
    responses = run_together(api, calls)
    assert sorted(response.status_code for response in responses) == [201, 409]
    assert saved_count() == 1


def test_concurrent_manual_creations_have_one_winner(api, auth):
    calls = [
        lambda i=i: post_schedule(api, payload(title=f"Manual {i}"), auth)
        for i in range(2)
    ]
    responses = run_together(api, calls)
    assert sorted(response.status_code for response in responses) == [201, 409]
    assert saved_count() == 1


def test_concurrent_update_and_batch_have_one_conflict_free_winner(api, auth):
    schedule_id = seed_schedule(start_time="09:00", end_time="10:00")
    calls = [
        lambda: api.patch(
            f"/api/schedules/{schedule_id}",
            json={"start_time": "09:30", "end_time": "10:30"},
            headers=auth,
        ),
        lambda: api.post(
            "/api/schedules/batch",
            json={"items": [payload(title="Adjacent batch", start_time="10:00", end_time="11:00")]},
            headers=auth,
        ),
    ]
    responses = run_together(api, calls)
    assert sorted(response.status_code for response in responses) in ([200, 409], [201, 409])

    with database.db_session() as db:
        rows = cast(
            list[dict[str, str]],
            db.execute("SELECT date, start_time, end_time FROM schedules WHERE user_id = 1").fetchall(),
        )
    assert len(rows) in (1, 2)
    assert all(
        not (left["date"] == right["date"] and left["start_time"] < right["end_time"] and left["end_time"] > right["start_time"])
        for index, left in enumerate(rows)
        for right in rows[index + 1:]
    )


def test_concurrent_delete_and_approval_have_a_serializable_outcome(api, auth):
    schedule_id = seed_schedule()
    calls = [
        lambda: api.delete(f"/api/schedules/{schedule_id}", headers=auth),
        lambda: api.post("/api/schedules/batch", json={"items": [payload(title="Replacement")]}, headers=auth),
    ]
    delete_response, approval_response = run_together(api, calls)
    assert delete_response.status_code == 204
    assert approval_response.status_code in (201, 409)
    assert saved_count() == (1 if approval_response.status_code == 201 else 0)


def test_waiting_writer_observes_preceding_commit_at_read_committed(
    api, auth, monkeypatch
):
    entered_lock = Event()
    original_lock = schedule_store.lock_schedule_owner

    def signaled_lock(db, user_id):
        if user_id == 1:
            entered_lock.set()
        return original_lock(db, user_id)

    monkeypatch.setattr(schedule_store, "lock_schedule_owner", signaled_lock)
    with ThreadPoolExecutor(max_workers=1) as executor:
        with database.db_session() as blocker:
            isolation = cast(dict[str, str], blocker.execute("SHOW transaction_isolation").fetchone())
            assert isolation["transaction_isolation"] == "read committed"
            original_lock(blocker, 1)
            future = executor.submit(post_schedule, api, payload(title="Waiting writer"), auth)
            assert entered_lock.wait(timeout=5)

            deadline = monotonic() + 5
            lock_wait_seen = False
            while monotonic() < deadline:
                with database.db_session() as probe:
                    wait_row = probe.execute(
                        """SELECT EXISTS (
                            SELECT 1 FROM pg_stat_activity
                            WHERE datname = current_database()
                              AND pid <> pg_backend_pid()
                              AND wait_event_type = 'Lock'
                              AND query LIKE '%FOR NO KEY UPDATE%'
                        ) AS waiting"""
                    ).fetchone()
                    lock_wait_seen = cast(dict[str, bool], wait_row)["waiting"]
                if lock_wait_seen:
                    break
                Event().wait(0.01)
            assert lock_wait_seen, "writer did not reach the PostgreSQL owner-row lock"

            schedule_store._insert_schedule(
                blocker,
                1,
                ScheduleCreate(**payload(title="Prior commit")),
            )
        response = future.result(timeout=10)

    assert response.status_code == 409
    assert response.json()["code"] == "schedule_conflict"
    assert saved_count() == 1


def test_different_owner_mutations_do_not_wait_on_each_others_owner_lock(api):
    with ThreadPoolExecutor(max_workers=1) as executor:
        with database.db_session() as blocker:
            schedule_store.lock_schedule_owner(blocker, 1)
            future = executor.submit(
                post_schedule,
                api,
                payload(title="Independent calendar", start_time="09:00", end_time="10:00"),
                SECOND_AUTH,
            )
            response = future.result(timeout=10)
    assert response.status_code == 201
    assert saved_count() == 1


def install_insert_failure_trigger(deferred=False):
    trigger_name = f"schedule_failure_{uuid4().hex}"
    function_name = f"schedule_failure_fn_{uuid4().hex}"
    with database.db_session() as db:
        db.execute(
            sql.SQL(
                """CREATE FUNCTION {}() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN
                    IF NEW.title = 'PRIVATE_TRIGGER_FAILURE' THEN
                        RAISE EXCEPTION 'PRIVATE_DATABASE_DIAGNOSTIC';
                    END IF;
                    RETURN NEW;
                END;
                $$"""
            ).format(sql.Identifier(function_name))
        )
        if deferred:
            db.execute(
                sql.SQL(
                    """CREATE CONSTRAINT TRIGGER {}
                    AFTER INSERT ON schedules DEFERRABLE INITIALLY DEFERRED
                    FOR EACH ROW EXECUTE FUNCTION {}()"""
                ).format(sql.Identifier(trigger_name), sql.Identifier(function_name))
            )
        else:
            db.execute(
                sql.SQL(
                    """CREATE TRIGGER {} BEFORE INSERT ON schedules
                    FOR EACH ROW EXECUTE FUNCTION {}()"""
                ).format(sql.Identifier(trigger_name), sql.Identifier(function_name))
            )


def test_insert_failure_rolls_back_prior_batch_items_and_is_sanitized(api, auth):
    install_insert_failure_trigger()
    response = api.post(
        "/api/schedules/batch",
        json={"items": [payload(title="First item"), payload(title="PRIVATE_TRIGGER_FAILURE", start_time="10:00", end_time="11:00")]},
        headers=auth,
    )
    assert response.status_code == 500
    assert response.json() == {
        "detail": "The schedule operation could not be completed.",
        "code": "internal_error",
    }
    assert "PRIVATE_TRIGGER_FAILURE" not in response.text
    assert "PRIVATE_DATABASE_DIAGNOSTIC" not in response.text
    assert saved_count() == 0


def test_deferred_commit_failure_rolls_back_batch_and_is_sanitized(api, auth):
    install_insert_failure_trigger(deferred=True)
    response = api.post(
        "/api/schedules/batch",
        json={"items": [payload(title="First item"), payload(title="PRIVATE_TRIGGER_FAILURE", start_time="10:00", end_time="11:00")]},
        headers=auth,
    )
    assert response.status_code == 500
    assert "PRIVATE_DATABASE_DIAGNOSTIC" not in response.text
    assert saved_count() == 0


def test_schedule_validation_and_authentication_contracts_are_safe(api):
    private_value = "PRIVATE_SUBMITTED_VALUE"
    invalid = api.post(
        "/api/schedules",
        json={**payload(title=private_value), "date": "not-a-date"},
        headers={"Authorization": "Bearer synthetic-token-1"},
    )
    assert invalid.status_code == 422
    assert invalid.json()["code"] == "validation_error"
    assert isinstance(invalid.json()["detail"], str)
    assert private_value not in invalid.text

    unauthenticated = api.get("/api/schedules")
    assert unauthenticated.status_code == 401
    assert unauthenticated.json() == {"detail": "Invalid or expired session"}
    assert unauthenticated.headers["www-authenticate"] == "Bearer"
    assert saved_count() == 0


def test_schedule_openapi_declares_success_and_error_contracts(api):
    openapi = api.get("/openapi.json").json()
    paths = openapi["paths"]
    schemas = openapi["components"]["schemas"]
    assert "task_id" in schemas["Schedule"]["properties"]
    assert "task_id" in schemas["ScheduleCreate"]["properties"]
    assert "task_id" not in schemas["ScheduleCreate"].get("required", [])
    expected = {
        ("get", "/api/schedules"): {"200", "401", "500"},
        ("post", "/api/schedules"): {"201", "401", "409", "422", "500"},
        ("post", "/api/schedules/batch"): {"201", "401", "409", "422", "500"},
        ("get", "/api/schedules/{schedule_id}"): {"200", "401", "404", "422", "500"},
        ("patch", "/api/schedules/{schedule_id}"): {"200", "401", "404", "409", "422", "500"},
        ("delete", "/api/schedules/{schedule_id}"): {"204", "401", "404", "422", "500"},
        ("delete", "/api/schedules"): {"200", "401", "500"},
    }
    for (method, path), statuses in expected.items():
        assert statuses <= set(paths[path][method]["responses"])

    description = paths["/api/schedules/batch"]["post"]["description"]
    assert "reload GET /api/schedules" in description
    assert "retain the proposal" in description
    assert "historical overlaps are preserved" in description
    conflict_schema = paths["/api/schedules/batch"]["post"]["responses"]["409"]["content"]["application/json"]["schema"]["$ref"]
    assert conflict_schema.endswith("/ScheduleConflictResponse")
