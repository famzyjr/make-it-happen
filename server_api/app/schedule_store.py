"""Owner-scoped PostgreSQL persistence for schedules."""

from collections.abc import Mapping
from typing import Any, cast
from uuid import uuid4

from psycopg import Connection

from .database import DatabaseError
from .security import to_iso, utcnow
from .schedule_schemas import Schedule, ScheduleChanges, ScheduleCreate


class ScheduleConflictError(Exception):
    """A proposed interval conflicts with another block on this calendar."""

    def __init__(self, conflicts: list[dict]):
        self.conflicts = conflicts
        super().__init__("Schedule intervals overlap.")


class ScheduleOwnerNotFound(Exception):
    """The authenticated owner disappeared before a schedule mutation."""


class ScheduleTaskNotFound(Exception):
    """A requested task link is missing or is not owned by the calendar owner."""


def lock_schedule_owner(db: Connection, user_id: int) -> None:
    """Serialize cooperating application mutations until transaction end.

    Direct database writers that bypass this lock are not serialized.
    """

    owner = db.execute(
        "SELECT id FROM users WHERE id = %s FOR NO KEY UPDATE",
        (user_id,),
    ).fetchone()
    if owner is None:
        raise ScheduleOwnerNotFound


def list_schedules(
    db: Connection,
    user_id: int,
    *,
    schedule_id: str | None = None,
) -> list[Schedule]:
    """Retrieve schedules belonging only to the authenticated user."""

    query = """
        SELECT id, title, date, start_time, end_time,
               category, source, created_at, task_id
        FROM schedules
        WHERE user_id = %s
    """
    parameters = (user_id,)

    if schedule_id is not None:
        query += " AND id = %s"
        parameters = (user_id, schedule_id)

    query += " ORDER BY date ASC, start_time ASC, id ASC"
    return [
        Schedule(**cast(Mapping[str, Any], row))
        for row in db.execute(query, parameters).fetchall()
    ]


def get_schedule(
    db: Connection,
    user_id: int,
    schedule_id: str,
) -> Schedule | None:
    """Retrieve one schedule owned by the authenticated user."""

    schedules = list_schedules(db, user_id, schedule_id=schedule_id)
    return schedules[0] if schedules else None


def _require_task_owner(db: Connection, user_id: int, task_id: str) -> None:
    """Lock and validate a task only after taking the owner lock."""

    row = db.execute(
        "SELECT id FROM tasks WHERE id = %s AND user_id = %s FOR UPDATE",
        (task_id, user_id),
    ).fetchone()
    if row is None:
        raise ScheduleTaskNotFound


def _find_overlap(
    db: Connection,
    user_id: int,
    date: str,
    start_time: str,
    end_time: str,
    *,
    exclude_schedule_id: str | None = None,
) -> dict | None:
    query = """
        SELECT id, date, start_time, end_time
        FROM schedules
        WHERE user_id = %s
          AND date = %s
          AND start_time < %s
          AND end_time > %s
    """
    parameters: tuple = (user_id, date, end_time, start_time)

    if exclude_schedule_id is not None:
        query += " AND id <> %s"
        parameters += (exclude_schedule_id,)

    query += " ORDER BY start_time, id LIMIT 1"
    row = db.execute(query, parameters).fetchone()
    return cast(dict[str, str] | None, row)


def _conflict_with_saved(index: int, saved: dict) -> dict:
    return {
        "schedule_id": saved["id"],
        "item_index": index,
        "date": saved["date"],
        "start_time": saved["start_time"],
        "end_time": saved["end_time"],
    }


def _raise_if_batch_conflicts(
    db: Connection,
    user_id: int,
    items: list[ScheduleCreate],
) -> None:
    for index, item in enumerate(items):
        saved = _find_overlap(
            db,
            user_id,
            item.date.isoformat(),
            item.start_time,
            item.end_time,
        )
        if saved is not None:
            raise ScheduleConflictError([_conflict_with_saved(index, saved)])

        for other_index in range(index):
            other = items[other_index]
            if (
                item.date == other.date
                and item.start_time < other.end_time
                and item.end_time > other.start_time
            ):
                raise ScheduleConflictError([
                    {
                        "item_index": index,
                        "conflicting_item_index": other_index,
                        "date": other.date.isoformat(),
                        "start_time": other.start_time,
                        "end_time": other.end_time,
                    }
                ])


def _insert_schedule(
    db: Connection,
    user_id: int,
    payload: ScheduleCreate,
) -> Schedule:
    schedule_id = str(uuid4())
    now = to_iso(utcnow())
    db.execute(
        """
        INSERT INTO schedules (
            id, user_id, title, date, start_time, end_time,
            category, source, created_at, task_id
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            schedule_id,
            user_id,
            payload.title,
            payload.date.isoformat(),
            payload.start_time,
            payload.end_time,
            payload.category,
            payload.source,
            now,
            str(payload.task_id) if payload.task_id is not None else None,
        ),
    )
    schedule = get_schedule(db, user_id, schedule_id)
    if schedule is None:
        raise DatabaseError("Inserted schedule could not be retrieved")
    return schedule


def create_schedules(
    db: Connection,
    user_id: int,
    payloads: list[ScheduleCreate],
) -> list[Schedule]:
    """Validate and insert one calendar mutation atomically."""

    lock_schedule_owner(db, user_id)
    for payload in payloads:
        if payload.task_id is not None:
            _require_task_owner(db, user_id, str(payload.task_id))
    _raise_if_batch_conflicts(db, user_id, payloads)
    return [_insert_schedule(db, user_id, payload) for payload in payloads]


def create_schedule(
    db: Connection,
    user_id: int,
    payload: ScheduleCreate,
) -> Schedule:
    """Create a conflict-free schedule for the authenticated owner."""

    return create_schedules(db, user_id, [payload])[0]


def update_schedule(
    db: Connection,
    user_id: int,
    schedule_id: str,
    changes: ScheduleChanges,
) -> Schedule | None:
    """Update an owned schedule, validating any changed calendar interval."""

    lock_schedule_owner(db, user_id)
    current = cast(
        dict[str, str] | None,
        db.execute(
            """
            SELECT id, date, start_time, end_time
            FROM schedules
            WHERE id = %s AND user_id = %s
            FOR UPDATE
            """,
            (schedule_id, user_id),
        ).fetchone(),
    )
    if current is None:
        return None

    if "task_id" in changes and changes["task_id"] is not None:
        _require_task_owner(db, user_id, str(changes["task_id"]))

    requested_date = changes.get("date")
    date = requested_date.isoformat() if requested_date is not None else current["date"]
    start_time = changes.get("start_time", current["start_time"])
    end_time = changes.get("end_time", current["end_time"])
    interval_changed = (date, start_time, end_time) != (
        current["date"],
        current["start_time"],
        current["end_time"],
    )

    if interval_changed:
        if end_time <= start_time:
            raise ValueError("End time must be later than start time")
        saved = _find_overlap(
            db,
            user_id,
            date,
            start_time,
            end_time,
            exclude_schedule_id=schedule_id,
        )
        if saved is not None:
            raise ScheduleConflictError([{
                "schedule_id": saved["id"],
                "date": saved["date"],
                "start_time": saved["start_time"],
                "end_time": saved["end_time"],
            }])

    editable_columns = ("title", "date", "start_time", "end_time", "category", "source", "task_id")
    assignments = []
    values = []
    for column in editable_columns:
        if column in changes:
            if column == "date":
                assert requested_date is not None
                value = requested_date.isoformat()
            elif column == "task_id":
                task_id = changes.get("task_id")
                value = str(task_id) if task_id is not None else None
            else:
                value = changes.get(column)
            assignments.append(f"{column} = %s")
            values.append(value)

    if assignments:
        db.execute(
            f"UPDATE schedules SET {', '.join(assignments)} "
            "WHERE id = %s AND user_id = %s",
            (*values, schedule_id, user_id),
        )

    return get_schedule(db, user_id, schedule_id)


def delete_schedule(
    db: Connection,
    user_id: int,
    schedule_id: str,
) -> bool:
    """Delete one schedule belonging to the authenticated owner."""

    lock_schedule_owner(db, user_id)
    cursor = db.execute(
        "DELETE FROM schedules WHERE id = %s AND user_id = %s",
        (schedule_id, user_id),
    )
    return cursor.rowcount != 0


def delete_all_schedules(db: Connection, user_id: int) -> int:
    """Delete all schedules belonging to one owner."""

    lock_schedule_owner(db, user_id)
    cursor = db.execute("DELETE FROM schedules WHERE user_id = %s", (user_id,))
    return cursor.rowcount
