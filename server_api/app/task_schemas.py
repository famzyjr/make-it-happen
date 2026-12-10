"""Public task models and validation for confirmed task writes."""

import re
from datetime import date
from typing import Annotated, Literal, TypedDict
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    with_config,
)

MAX_SUBTASKS = 8
Category = Literal["personal", "education", "work", "project", "other"]
Priority = Literal["low", "medium", "high"]
TaskStatus = Literal["pending", "in_progress", "completed"]
Estimate = Annotated[int, Field(strict=True, ge=1, le=1440)]


def validate_text(value: str) -> str:
    # SQLite's length() stops at the first NUL. Reject text it cannot count or encode.
    if "\x00" in value:
        raise ValueError("Text cannot contain NUL characters")
    value.encode("utf-8")
    return value


def validate_date_format(value: object) -> object:
    if not isinstance(value, str) or re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) is None:
        raise ValueError("Use a YYYY-MM-DD date")
    return value


Title = Annotated[
    str,
    StringConstraints(strict=True, strip_whitespace=True, min_length=2, max_length=100),
    AfterValidator(validate_text),
]
Description = Annotated[str, StringConstraints(strict=True, max_length=500), AfterValidator(validate_text)]
CalendarDate = Annotated[date, BeforeValidator(validate_date_format)]


class SubtaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Title
    estimated_minutes: Estimate | None = Field(default=None, description="Whole minutes, or null by default.")


class SubtaskAppend(BaseModel):
    model_config = ConfigDict(extra="forbid")

    subtasks: list[SubtaskCreate] = Field(min_length=1, max_length=MAX_SUBTASKS)


@with_config(ConfigDict(extra="forbid", json_schema_extra={"minProperties": 1}))
class SubtaskChanges(TypedDict, total=False):
    title: Title
    estimated_minutes: Estimate | None
    completed: StrictBool


def require_subtask_changes(changes: SubtaskChanges) -> SubtaskChanges:
    if not changes:
        raise ValueError("Supply at least one editable subtask field")
    return changes


SubtaskPatch = Annotated[SubtaskChanges, AfterValidator(require_subtask_changes)]


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Title
    description: Description = ""
    category: Category = "personal"
    priority: Priority = "medium"
    status: TaskStatus = "pending"
    due_date: CalendarDate | None = Field(default=None, description="YYYY-MM-DD, or null by default.")
    estimated_minutes: Estimate | None = Field(default=None, description="Whole minutes, or null by default.")
    subtasks: list[SubtaskCreate] = Field(
        default_factory=list, max_length=MAX_SUBTASKS, json_schema_extra={"default": []},
    )


@with_config(ConfigDict(extra="forbid", json_schema_extra={"minProperties": 1}))
class TaskChanges(TypedDict, total=False):
    title: Title
    description: Description
    category: Category
    priority: Priority
    status: TaskStatus
    due_date: CalendarDate | None
    estimated_minutes: Estimate | None


def require_changes(changes: TaskChanges) -> TaskChanges:
    if not changes:
        raise ValueError("Supply at least one editable task field")
    return changes


TaskPatch = Annotated[TaskChanges, AfterValidator(require_changes)]


class Subtask(BaseModel):
    id: UUID
    title: str
    estimated_minutes: Estimate | None
    position: int
    completed_at: AwareDatetime | None


class Task(BaseModel):
    model_config = ConfigDict(json_schema_extra={"examples": [{
        "id": "338075ba-5075-4751-b869-633c279dd682",
        "title": "Prepare showcase",
        "description": "",
        "category": "personal",
        "priority": "medium",
        "status": "completed",
        "due_date": "2026-12-11",
        "estimated_minutes": 45,
        "created_at": "2026-12-10T08:00:00Z",
        "updated_at": "2026-12-10T08:45:00Z",
        "completed_at": "2026-12-10T08:45:00Z",
        "subtasks": [{
            "id": "ab63fdec-464d-4512-8ddf-a29a32b22cdb",
            "title": "Draft the outline",
            "estimated_minutes": 15,
            "position": 0,
            "completed_at": "2026-12-10T08:15:00Z",
        }],
    }]})

    id: UUID
    title: str
    description: str
    category: Category
    priority: Priority
    status: TaskStatus
    due_date: date | None
    estimated_minutes: Estimate | None
    created_at: AwareDatetime
    updated_at: AwareDatetime
    completed_at: AwareDatetime | None
    subtasks: list[Subtask]


class TaskList(BaseModel):
    items: list[Task]
