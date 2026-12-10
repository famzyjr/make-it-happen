"""Deterministic ranking and explanations for next-action recommendations."""

from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Any

from .do_next_schemas import DoNextItem, NextSubtask

_MONTH_NAMES = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


@dataclass(frozen=True)
class SubtaskState:
    id: str
    title: str
    estimated_minutes: int | None
    position: int
    completed_at: str | None


@dataclass
class TaskState:
    id: str
    title: str
    due_date: date | None
    priority: str
    status: str
    created_at: datetime
    subtasks: list[SubtaskState] = field(default_factory=list)

    @property
    def started(self) -> bool:
        return self.status == "in_progress" or any(
            subtask.completed_at is not None for subtask in self.subtasks
        )


def parse_utc_instant(value: str) -> datetime:
    """Parse persisted ISO timestamps and compare them as UTC instants."""
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _rank_key(task: TaskState, local_date: date) -> tuple[Any, ...]:
    if task.due_date is None:
        deadline_bucket = 3
    elif task.due_date < local_date:
        deadline_bucket = 0
    elif task.due_date == local_date:
        deadline_bucket = 1
    else:
        deadline_bucket = 2

    return (
        deadline_bucket,
        task.due_date or date.max,
        {"high": 0, "medium": 1, "low": 2}[task.priority],
        0 if task.started else 1,
        task.created_at,
        task.id,
    )


def _explanation(task: TaskState, local_date: date) -> str:
    if task.due_date is None:
        deadline = "No deadline."
    elif task.due_date < local_date:
        deadline = f"Overdue since {task.due_date.day} {_MONTH_NAMES[task.due_date.month - 1]}."
    elif task.due_date == local_date:
        deadline = "Due today."
    else:
        deadline = f"Due {task.due_date.day} {_MONTH_NAMES[task.due_date.month - 1]}."

    parts = [deadline, f"{task.priority.capitalize()} priority."]
    if task.started:
        parts.append("Already started.")
    return " ".join(parts)


def rank_recommendations(
    tasks: list[TaskState], local_date: date, limit: int = 3
) -> list[DoNextItem]:
    """Sort with the approved lexicographic precedence and format the top items."""
    ranked = sorted(tasks, key=lambda task: _rank_key(task, local_date))[:limit]
    recommendations: list[DoNextItem] = []
    for task in ranked:
        incomplete = [
            subtask for subtask in task.subtasks if subtask.completed_at is None
        ]
        first_incomplete = min(
            incomplete, key=lambda subtask: subtask.position, default=None
        )
        recommendations.append(
            DoNextItem(
                task_id=task.id,
                title=task.title,
                reason=_explanation(task, local_date),
                next_subtask=(
                    NextSubtask(
                        id=first_incomplete.id,
                        title=first_incomplete.title,
                        estimated_minutes=first_incomplete.estimated_minutes,
                    )
                    if first_incomplete is not None
                    else None
                ),
            )
        )
    return recommendations
