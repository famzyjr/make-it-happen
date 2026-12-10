"""Owner-scoped SQLite persistence and canonical task retrieval."""

import sqlite3
from uuid import uuid4

from .security import to_iso, utcnow
from .task_schemas import MAX_SUBTASKS, Subtask, SubtaskChanges, SubtaskCreate, Task, TaskChanges, TaskCreate

TASK_COLUMNS = (
    "id", "title", "description", "category", "priority", "status", "due_date",
    "estimated_minutes", "created_at", "updated_at", "completed_at",
)
EDITABLE_COLUMNS = ("title", "description", "category", "priority", "status", "due_date", "estimated_minutes")
SUBTASK_SCOPE = "id = ? AND task_id = (SELECT id FROM tasks WHERE id = ? AND user_id = ?)"


class SubtaskCapacityExceeded(Exception):
    """The entire append cannot fit in the owned parent task."""


def list_tasks(db: sqlite3.Connection, user_id: int, *, task_id: str | None = None) -> list[Task]:
    """Read parents and ordered children in one SQLite snapshot."""
    query = """
        SELECT t.id, t.title, t.description, t.category, t.priority, t.status,
               t.due_date, t.estimated_minutes, t.created_at, t.updated_at, t.completed_at,
               s.id AS subtask_id, s.title AS subtask_title,
               s.estimated_minutes AS subtask_estimated_minutes, s.position AS subtask_position,
               s.completed_at AS subtask_completed_at
        FROM tasks AS t
        LEFT JOIN subtasks AS s ON s.task_id = t.id
        WHERE t.user_id = ?
    """
    parameters = (user_id,)
    if task_id is not None:
        query += " AND t.id = ?"
        parameters = (user_id, task_id)
    query += " ORDER BY t.created_at DESC, t.id ASC, s.position ASC"

    tasks: dict[str, Task] = {}
    for row in db.execute(query, parameters):
        task = tasks.get(row["id"])
        if task is None:
            task = Task(**{column: row[column] for column in TASK_COLUMNS}, subtasks=[])
            tasks[row["id"]] = task
        if row["subtask_id"] is not None:
            task.subtasks.append(Subtask(
                id=row["subtask_id"],
                title=row["subtask_title"],
                estimated_minutes=row["subtask_estimated_minutes"],
                position=row["subtask_position"],
                completed_at=row["subtask_completed_at"],
            ))
    return list(tasks.values())


def get_task(db: sqlite3.Connection, user_id: int, task_id: str) -> Task | None:
    tasks = list_tasks(db, user_id, task_id=task_id)
    return tasks[0] if tasks else None


def _insert_subtasks(
    db: sqlite3.Connection, task_id: str, subtasks: list[SubtaskCreate], *, start: int = 0,
) -> None:
    """Insert steps for a parent already created or owner-checked in this write transaction."""
    db.executemany(
        """
        INSERT INTO subtasks (id, task_id, title, estimated_minutes, position)
        VALUES (?, ?, ?, ?, ?)
        """,
        (
            (str(uuid4()), task_id, subtask.title, subtask.estimated_minutes, position)
            for position, subtask in enumerate(subtasks, start=start)
        ),
    )


def create_task(db: sqlite3.Connection, user_id: int, payload: TaskCreate) -> Task:
    """Insert a parent and its children in the caller's transaction."""
    task_id = str(uuid4())
    now = to_iso(utcnow())
    due_date = payload.due_date.isoformat() if payload.due_date is not None else None
    db.execute(
        """
        INSERT INTO tasks (
            id, user_id, title, description, category, priority, status,
            due_date, estimated_minutes, created_at, updated_at, completed_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            task_id, user_id, payload.title, payload.description, payload.category,
            payload.priority, payload.status, due_date, payload.estimated_minutes,
            now, now, now if payload.status == "completed" else None,
        ),
    )
    _insert_subtasks(db, task_id, payload.subtasks)
    task = get_task(db, user_id, task_id)
    if task is None:
        raise sqlite3.DatabaseError("Inserted task could not be retrieved")
    return task


def update_task(
    db: sqlite3.Connection, user_id: int, task_id: str, changes: TaskChanges,
) -> Task | None:
    # Take the write lock before assigning the mutation timestamp. The UPDATE evaluates
    # completion against the current row and only writes explicitly requested fields.
    db.execute("BEGIN IMMEDIATE")
    now = to_iso(utcnow())
    assignments = ["updated_at = ?"]
    values = [now]
    for column in EDITABLE_COLUMNS:
        if column in changes:
            assignments.append(f"{column} = ?")
            value = changes[column]
            if column == "due_date" and value is not None:
                value = value.isoformat()
            values.append(value)
    if "status" in changes:
        assignments.append("completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, ?) ELSE NULL END")
        values.extend((changes["status"], now))

    cursor = db.execute(
        f"UPDATE tasks SET {', '.join(assignments)} WHERE id = ? AND user_id = ?",
        (*values, task_id, user_id),
    )
    if cursor.rowcount == 0:
        return None
    return get_task(db, user_id, task_id)


def delete_task(db: sqlite3.Connection, user_id: int, task_id: str) -> bool:
    cursor = db.execute("DELETE FROM tasks WHERE id = ? AND user_id = ?", (task_id, user_id))
    return cursor.rowcount != 0


def _refresh_parent(
    db: sqlite3.Connection, user_id: int, task_id: str, now: str,
) -> Task:
    db.execute(
        "UPDATE tasks SET updated_at = ? WHERE id = ? AND user_id = ?",
        (now, task_id, user_id),
    )
    task = get_task(db, user_id, task_id)
    if task is None:
        raise sqlite3.DatabaseError("Updated parent could not be retrieved")
    return task


def append_subtasks(
    db: sqlite3.Connection, user_id: int, task_id: str, subtasks: list[SubtaskCreate],
) -> Task | None:
    # Serialize the ownership, capacity and position checks with competing writers.
    db.execute("BEGIN IMMEDIATE")
    parent = db.execute(
        """
        SELECT t.id, COUNT(s.id) AS step_count, COALESCE(MAX(s.position), -1) AS last_position
        FROM tasks AS t
        LEFT JOIN subtasks AS s ON s.task_id = t.id
        WHERE t.id = ? AND t.user_id = ?
        GROUP BY t.id
        """,
        (task_id, user_id),
    ).fetchone()
    if parent is None:
        return None
    if parent["step_count"] + len(subtasks) > MAX_SUBTASKS:
        raise SubtaskCapacityExceeded
    _insert_subtasks(db, parent["id"], subtasks, start=parent["last_position"] + 1)
    return _refresh_parent(db, user_id, task_id, to_iso(utcnow()))


def update_subtask(
    db: sqlite3.Connection, user_id: int, task_id: str, subtask_id: str, changes: SubtaskChanges,
) -> Task | None:
    db.execute("BEGIN IMMEDIATE")
    now = to_iso(utcnow())
    assignments = []
    values = []
    for column in ("title", "estimated_minutes"):
        if column in changes:
            assignments.append(f"{column} = ?")
            values.append(changes[column])
    if "completed" in changes:
        assignments.append("completed_at = CASE WHEN ? THEN COALESCE(completed_at, ?) ELSE NULL END")
        values.extend((changes["completed"], now))

    cursor = db.execute(
        f"UPDATE subtasks SET {', '.join(assignments)} WHERE {SUBTASK_SCOPE}",
        (*values, subtask_id, task_id, user_id),
    )
    if cursor.rowcount == 0:
        return None
    return _refresh_parent(db, user_id, task_id, now)


def delete_subtask(
    db: sqlite3.Connection, user_id: int, task_id: str, subtask_id: str,
) -> Task | None:
    # DELETE acquires the write lock and checks child membership and ownership in one statement.
    cursor = db.execute(f"DELETE FROM subtasks WHERE {SUBTASK_SCOPE}", (subtask_id, task_id, user_id))
    if cursor.rowcount == 0:
        return None
    return _refresh_parent(db, user_id, task_id, to_iso(utcnow()))
