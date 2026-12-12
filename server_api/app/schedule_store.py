
"""Owner-scoped PostgreSQL persistence for schedules."""

from uuid import uuid4

from psycopg import Connection

from .database import DatabaseError
from .security import to_iso, utcnow
from .schedule_schemas import (
    Schedule,
    ScheduleChanges,
    ScheduleCreate,
)


def list_schedules(
    db: Connection,
    user_id: int,
    *,
    schedule_id: str | None = None,
) -> list[Schedule]:
    """Retrieve schedules belonging only to the authenticated user."""

    query = """
        SELECT id, title, date, start_time, end_time,
               category, source, created_at
        FROM schedules
        WHERE user_id = %s
    """

    parameters = (user_id,)

    if schedule_id is not None:
        query += " AND id = %s"
        parameters = (user_id, schedule_id)

    query += " ORDER BY date ASC, start_time ASC, id ASC"

    return [
        Schedule(**row)
        for row in db.execute(query, parameters).fetchall()
    ]


def get_schedule(
    db: Connection,
    user_id: int,
    schedule_id: str,
) -> Schedule | None:
    """Retrieve one schedule owned by the authenticated user."""

    schedules = list_schedules(
        db,
        user_id,
        schedule_id=schedule_id,
    )

    return schedules[0] if schedules else None


def create_schedule(
    db: Connection,
    user_id: int,
    payload: ScheduleCreate,
) -> Schedule:
    """Create a schedule for the authenticated user."""

    schedule_id = str(uuid4())
    now = to_iso(utcnow())

    db.execute(
        """
        INSERT INTO schedules (
            id,
            user_id,
            title,
            date,
            start_time,
            end_time,
            category,
            source,
            created_at
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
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
        ),
    )

    schedule = get_schedule(db, user_id, schedule_id)

    if schedule is None:
        raise DatabaseError("Inserted schedule could not be retrieved")

    return schedule


def update_schedule(
    db: Connection,
    user_id: int,
    schedule_id: str,
    changes: ScheduleChanges,
) -> Schedule | None:
    """Update only explicitly supplied fields on an owned schedule."""

    current = db.execute(
        """
        SELECT id, start_time, end_time
        FROM schedules
        WHERE id = %s AND user_id = %s
        FOR UPDATE
        """,
        (schedule_id, user_id),
    ).fetchone()

    if current is None:
        return None

    updated_values = {
        "title": changes.get("title", None),
        "date": changes.get("date", None),
        "start_time": changes.get("start_time", None),
        "end_time": changes.get("end_time", None),
        "category": changes.get("category", None),
        "source": changes.get("source", None),
    }

    start_time = (
        updated_values["start_time"]
        if "start_time" in changes
        else current["start_time"]
    )

    end_time = (
        updated_values["end_time"]
        if "end_time" in changes
        else current["end_time"]
    )

    if end_time <= start_time:
        raise ValueError("End time must be later than start time")

    editable_columns = (
        "title",
        "date",
        "start_time",
        "end_time",
        "category",
        "source",
    )

    assignments = []
    values = []

    for column in editable_columns:
        if column in changes:
            value = changes[column]

            if column == "date":
                value = value.isoformat()

            assignments.append(f"{column} = %s")
            values.append(value)

    if assignments:
        db.execute(
            f"""
            UPDATE schedules
            SET {", ".join(assignments)}
            WHERE id = %s AND user_id = %s
            """,
            (*values, schedule_id, user_id),
        )

    return get_schedule(db, user_id, schedule_id)


def delete_schedule(
    db: Connection,
    user_id: int,
    schedule_id: str,
) -> bool:
    """Delete only a schedule owned by the authenticated user."""

    cursor = db.execute(
        """
        DELETE FROM schedules
        WHERE id = %s AND user_id = %s
        """,
        (schedule_id, user_id),
    )

    return cursor.rowcount != 0


def delete_all_schedules(
    db: Connection,
    user_id: int,
) -> int:
    """Delete all schedules belonging to one user."""

    cursor = db.execute(
        """
        DELETE FROM schedules
        WHERE user_id = %s
        """,
        (user_id,),
    )

    return cursor.rowcount
