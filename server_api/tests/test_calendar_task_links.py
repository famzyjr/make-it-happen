"""Persistent task/calendar relationships and owner-safe lifecycle behavior."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import cast
from uuid import uuid4

from psycopg.errors import ForeignKeyViolation
import pytest

from app import database


SECOND_AUTH = {"Authorization": "Bearer synthetic-token-2"}


def create_task(api, auth, **changes):
    response = api.post(
        "/api/tasks",
        headers=auth,
        json={"title": "Prepare review", **changes},
    )
    assert response.status_code == 201, response.text
    return response.json()


def schedule_payload(**changes):
    return {
        "title": "Work on review",
        "date": "2035-04-12",
        "start_time": "09:00",
        "end_time": "10:00",
        "category": "Work",
        **changes,
    }


def test_linked_standalone_multiple_blocks_and_patch_lifecycle(api, auth):
    task = create_task(api, auth, due_date="2035-04-20")
    first = api.post(
        "/api/schedules",
        headers=auth,
        json=schedule_payload(task_id=task["id"]),
    )
    second = api.post(
        "/api/schedules",
        headers=auth,
        json=schedule_payload(
            title="Continue review", date="2035-04-13", task_id=task["id"]
        ),
    )
    standalone = api.post(
        "/api/schedules",
        headers=auth,
        json=schedule_payload(title="Personal block", date="2035-04-14"),
    )

    assert first.status_code == second.status_code == standalone.status_code == 201
    assert first.json()["task_id"] == second.json()["task_id"] == task["id"]
    assert standalone.json()["task_id"] is None

    listed = api.get("/api/schedules", headers=auth).json()["items"]
    assert {item["id"] for item in listed} == {
        first.json()["id"], second.json()["id"], standalone.json()["id"]
    }
    assert api.get(f"/api/schedules/{first.json()['id']}", headers=auth).json()["task_id"] == task["id"]

    renamed = api.patch(
        f"/api/tasks/{task['id']}", headers=auth, json={"title": "Renamed review"}
    )
    assert renamed.status_code == 200
    assert api.get(f"/api/schedules/{second.json()['id']}", headers=auth).json()["title"] == "Continue review"

    replacement = create_task(api, auth)
    changed = api.patch(
        f"/api/schedules/{first.json()['id']}",
        headers=auth,
        json={"task_id": replacement["id"], "date": "2035-04-15"},
    )
    assert changed.status_code == 200
    assert changed.json()["task_id"] == replacement["id"]
    assert changed.json()["date"] == "2035-04-15"

    unlinked = api.patch(
        f"/api/schedules/{first.json()['id']}",
        headers=auth,
        json={"task_id": None},
    )
    assert unlinked.status_code == 200
    assert unlinked.json()["task_id"] is None
    assert unlinked.json()["title"] == "Work on review"

    completed = api.patch(
        f"/api/tasks/{task['id']}", headers=auth, json={"status": "completed"}
    )
    reopened = api.patch(
        f"/api/tasks/{task['id']}", headers=auth, json={"status": "pending"}
    )
    assert completed.status_code == reopened.status_code == 200
    reloaded_task = api.get(f"/api/tasks/{task['id']}", headers=auth).json()
    assert reloaded_task["due_date"] == "2035-04-20"
    assert api.get(f"/api/schedules/{second.json()['id']}", headers=auth).json()["task_id"] == task["id"]


def test_approved_batch_accepts_only_explicit_valid_task_links(api, auth):
    task = create_task(api, auth)
    approved = api.post(
        "/api/schedules/batch",
        headers=auth,
        json={"items": [schedule_payload(task_id=task["id"])]},
    )
    assert approved.status_code == 201
    assert approved.json()["items"][0]["task_id"] == task["id"]

    invalid = api.post(
        "/api/schedules/batch",
        headers=auth,
        json={"items": [schedule_payload(task_id=str(uuid4()))]},
    )
    assert invalid.status_code == 422
    assert invalid.json() == {
        "detail": "Task reference is invalid.",
        "code": "invalid_task_reference",
        "errors": [],
    }


def test_missing_and_foreign_task_references_are_non_disclosing(api, auth):
    foreign = create_task(api, SECOND_AUTH)
    missing_id = str(uuid4())
    responses = [
        api.post(
            "/api/schedules",
            headers=auth,
            json=schedule_payload(task_id=task_id),
        )
        for task_id in (missing_id, foreign["id"])
    ]
    assert [(response.status_code, response.json()) for response in responses] == [
        (422, {
            "detail": "Task reference is invalid.",
            "code": "invalid_task_reference",
            "errors": [],
        }),
        (422, {
            "detail": "Task reference is invalid.",
            "code": "invalid_task_reference",
            "errors": [],
        }),
    ]
    assert foreign["id"] not in responses[1].text

    standalone = api.post("/api/schedules", headers=auth, json=schedule_payload())
    assert standalone.status_code == 201
    for task_id in (missing_id, foreign["id"]):
        rejected = api.patch(
            f"/api/schedules/{standalone.json()['id']}",
            headers=auth,
            json={"task_id": task_id},
        )
        assert rejected.status_code == 422
        assert rejected.json() == responses[0].json()


def test_database_composite_foreign_key_enforces_same_owner(api, auth):
    task = create_task(api, auth)
    schedule_id = str(uuid4())
    with database.db_session() as db:
        with pytest.raises(ForeignKeyViolation), db.transaction():
            db.execute(
                """INSERT INTO schedules
                (id,user_id,title,date,start_time,end_time,created_at,task_id)
                VALUES (%s,2,'Foreign link','2035-04-12','09:00','10:00','now',%s)""",
                (schedule_id, task["id"]),
            )



def test_task_deletion_atomically_unlinks_and_preserves_calendar_blocks(api, auth):
    task = create_task(api, auth)
    blocks = [
        api.post(
            "/api/schedules",
            headers=auth,
            json=schedule_payload(
                title=f"Snapshot {index}",
                date=f"2035-04-{12 + index}",
                task_id=task["id"],
            ),
        ).json()
        for index in range(2)
    ]

    deleted = api.delete(f"/api/tasks/{task['id']}", headers=auth)
    assert deleted.status_code == 204
    assert api.get(f"/api/tasks/{task['id']}", headers=auth).status_code == 404
    for original in blocks:
        saved = api.get(f"/api/schedules/{original['id']}", headers=auth)
        assert saved.status_code == 200
        assert saved.json()["task_id"] is None
        for field in ("title", "date", "start_time", "end_time", "category", "source"):
            assert saved.json()[field] == original[field]


def test_concurrent_task_deletion_and_schedule_linking_leave_no_orphan(api, auth):
    task = create_task(api, auth)
    barrier = Barrier(2)

    def delete():
        barrier.wait(timeout=10)
        return api.delete(f"/api/tasks/{task['id']}", headers=auth)

    def link():
        barrier.wait(timeout=10)
        return api.post(
            "/api/schedules",
            headers=auth,
            json=schedule_payload(task_id=task["id"]),
        )

    with ThreadPoolExecutor(max_workers=2) as executor:
        deleted_future = executor.submit(delete)
        linked_future = executor.submit(link)
        deleted = deleted_future.result(timeout=15)
        linked = linked_future.result(timeout=15)

    assert deleted.status_code == 204
    assert linked.status_code in (201, 422)
    with database.db_session() as db:
        assert db.execute("SELECT 1 FROM tasks WHERE id=%s", (task["id"],)).fetchone() is None
        linked_rows = cast(
            list[dict[str, str | None]],
            db.execute("SELECT task_id FROM schedules WHERE user_id=1").fetchall(),
        )
    assert all(row["task_id"] is None for row in linked_rows)
