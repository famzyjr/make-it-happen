"""Read-only endpoint for ranked, explainable next actions."""

from collections.abc import Callable
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, status
from psycopg import Connection

from ..database import DatabaseError, get_db
from ..dependencies import get_current_user
from ..do_next import (
    SubtaskState,
    TaskState,
    parse_utc_instant,
    rank_recommendations,
)
from ..do_next_schemas import DoNextResponse
from ..schemas import UserPublic

router = APIRouter(prefix="/tasks", tags=["tasks"])


def get_do_next_clock() -> Callable[[], datetime]:
    """Injectable UTC clock; tests can freeze it without changing global time."""
    return lambda: datetime.now(timezone.utc)


def _load_candidates(db: Connection, user_id: int) -> list[TaskState]:
    rows = db.execute(
        """
        SELECT
            t.id AS task_id,
            t.title AS task_title,
            t.due_date AS due_date,
            t.priority AS priority,
            t.status AS task_status,
            t.created_at AS task_created_at,
            s.id AS subtask_id,
            s.title AS subtask_title,
            s.estimated_minutes AS subtask_estimated_minutes,
            s.position AS subtask_position,
            s.completed_at AS subtask_completed_at
        FROM tasks AS t
        LEFT JOIN subtasks AS s ON s.task_id = t.id
        WHERE t.user_id = %s AND t.status <> 'completed'
        ORDER BY t.id ASC, s.position ASC
        """,
        (user_id,),
    ).fetchall()

    tasks_by_id: dict[str, TaskState] = {}
    for row in rows:
        task_id = row["task_id"]
        task = tasks_by_id.get(task_id)
        if task is None:
            task = TaskState(
                id=task_id,
                title=row["task_title"],
                due_date=(
                    date.fromisoformat(row["due_date"]) if row["due_date"] else None
                ),
                priority=row["priority"],
                status=row["task_status"],
                created_at=parse_utc_instant(row["task_created_at"]),
            )
            tasks_by_id[task_id] = task

        if row["subtask_id"] is not None:
            task.subtasks.append(
                SubtaskState(
                    id=row["subtask_id"],
                    title=row["subtask_title"],
                    estimated_minutes=row["subtask_estimated_minutes"],
                    position=row["subtask_position"],
                    completed_at=row["subtask_completed_at"],
                )
            )

    return list(tasks_by_id.values())


@router.get(
    "/do-next",
    response_model=DoNextResponse,
    summary="Rank and explain up to three next actions",
    responses={
        status.HTTP_401_UNAUTHORIZED: {
            "description": "Missing or invalid bearer session."
        },
        422: {
            "description": "The required timezone is not a valid IANA identifier."
        },
        status.HTTP_500_INTERNAL_SERVER_ERROR: {
            "description": "Recommendations could not be retrieved."
        },
    },
)
def do_next(
    timezone_name: str = Query(
        ...,
        alias="timezone",
        min_length=1,
        description=(
            "Required IANA timezone used to determine the user's local calendar date."
        ),
        examples=["Africa/Lagos", "UTC", "America/New_York"],
    ),
    current_user: UserPublic = Depends(get_current_user),
    db: Connection = Depends(get_db),
    clock: Callable[[], datetime] = Depends(get_do_next_clock),
) -> DoNextResponse:
    try:
        if timezone_name in {"localtime", "posixrules"} or timezone_name.startswith(("posix/", "right/")):
            raise ValueError("System-only timezone key")
        user_timezone = ZoneInfo(timezone_name)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        raise HTTPException(
            status_code=422,
            detail="timezone must be a valid IANA timezone identifier.",
        ) from None

    now = clock()
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    local_date = now.astimezone(user_timezone).date()

    try:
        candidates = _load_candidates(db, current_user.id)
        return DoNextResponse(items=rank_recommendations(candidates, local_date))
    except DatabaseError:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Recommendations could not be retrieved.",
        ) from None
