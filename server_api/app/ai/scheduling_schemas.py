"""Strict request and response models for AI schedule proposals."""

from datetime import date as calendar_date
from typing import Annotated

from pydantic import Field, StringConstraints, field_validator, model_validator

from ..schedule_schemas import ClockTime, Label, Title
from .schemas import CaptureTimezone, StrictModel


GoalText = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=3,
        max_length=2000,
    ),
]

WarningText = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=200,
    ),
]


class SchedulePlanningRequest(StrictModel):
    """User's request for an AI-generated schedule."""

    goal: GoalText
    timezone: CaptureTimezone
    planning_days: int = Field(default=5, ge=1, le=14)


class ScheduleProposalItem(StrictModel):
    """One proposed calendar block."""

    title: Title
    date: str = Field(
        pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$",
    )
    start_time: ClockTime
    end_time: ClockTime
    category: Label

    @field_validator("date")
    @classmethod
    def validate_calendar_date(cls, value: str) -> str:
        """Reject impossible calendar dates."""
        calendar_date.fromisoformat(value)
        return value

    @model_validator(mode="after")
    def validate_time_range(self):
        """Require the end time to be later than the start time."""
        if self.end_time <= self.start_time:
            raise ValueError("End time must be later than start time")

        return self


class ScheduleProposalResponse(StrictModel):
    """AI-generated schedule proposal. Not persisted automatically."""

    items: list[ScheduleProposalItem] = Field(max_length=50)
    warnings: list[WarningText] = Field(default_factory=list, max_length=20)