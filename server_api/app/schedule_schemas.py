"""Public schedule models and validation for schedule operations."""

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
    StringConstraints,
    model_validator,
    with_config,
)


def validate_text(value: str) -> str:
    """Reject text PostgreSQL cannot safely store."""
    if "\x00" in value:
        raise ValueError("Text cannot contain NUL characters")

    value.encode("utf-8")
    return value


def validate_date_format(value: object) -> object:
    """Require dates in YYYY-MM-DD format."""
    if (
        not isinstance(value, str)
        or re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) is None
    ):
        raise ValueError("Use a YYYY-MM-DD date")

    return value


Title = Annotated[
    str,
    StringConstraints(
        strict=True,
        strip_whitespace=True,
        min_length=2,
        max_length=100,
    ),
    AfterValidator(validate_text),
]

Label = Annotated[
    str,
    StringConstraints(
        strict=True,
        strip_whitespace=True,
        min_length=1,
        max_length=50,
    ),
    AfterValidator(validate_text),
]

CalendarDate = Annotated[
    date,
    BeforeValidator(validate_date_format),
]

ClockTime = Annotated[
    str,
    StringConstraints(
        strict=True,
        pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$",
    ),
]


class ScheduleCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Title
    date: CalendarDate
    start_time: ClockTime
    end_time: ClockTime
    category: Label = "Personal"
    source: Label = "Manual"
    task_id: UUID | None = None

    @model_validator(mode="after")
    def validate_time_range(self):
        if self.end_time <= self.start_time:
            raise ValueError("End time must be later than start time")

        return self


class ScheduleBatchCreate(BaseModel):
    """A batch of schedule sessions awaiting approval."""

    model_config = ConfigDict(extra="forbid")

    items: list[ScheduleCreate] = Field(min_length=1, max_length=50)


@with_config(
    ConfigDict(
        extra="forbid",
        json_schema_extra={"minProperties": 1},
    )
)
class ScheduleChanges(TypedDict, total=False):
    title: Title
    date: CalendarDate
    start_time: ClockTime
    end_time: ClockTime
    category: Label
    source: Label
    task_id: UUID | None


def require_schedule_changes(
    changes: ScheduleChanges,
) -> ScheduleChanges:
    if not changes:
        raise ValueError("Supply at least one editable schedule field")

    return changes


SchedulePatch = Annotated[
    ScheduleChanges,
    AfterValidator(require_schedule_changes),
]


class Schedule(BaseModel):
    id: str
    title: str
    date: date
    start_time: ClockTime
    end_time: ClockTime
    category: str
    source: str
    created_at: AwareDatetime
    task_id: str | None = None


class ScheduleList(BaseModel):
    items: list[Schedule]


class ScheduleMessageError(BaseModel):
    detail: str


class ScheduleValidationIssue(BaseModel):
    field: str
    message: str


class ScheduleValidationErrorResponse(BaseModel):
    detail: str
    code: Literal["validation_error", "invalid_schedule", "invalid_task_reference"]
    errors: list[ScheduleValidationIssue] = Field(default_factory=list)


class ScheduleConflictItem(BaseModel):
    schedule_id: str | None = Field(
        default=None,
        description="Conflicting saved block ID; null for a proposal-internal conflict.",
    )
    item_index: int | None = Field(
        default=None,
        description="Index of the submitted item that conflicts.",
    )
    conflicting_item_index: int | None = Field(
        default=None,
        description="Other submitted item index for an intra-batch conflict.",
    )
    date: CalendarDate = Field(description="Calendar date of the conflict.")
    start_time: ClockTime = Field(description="Conflicting interval start, inclusive.")
    end_time: ClockTime = Field(description="Conflicting interval end, exclusive.")


class ScheduleConflictResponse(BaseModel):
    detail: str
    code: Literal["schedule_conflict"] = "schedule_conflict"
    conflicts: list[ScheduleConflictItem]


class ScheduleInternalErrorResponse(BaseModel):
    detail: str
    code: Literal["internal_error"] = "internal_error"
