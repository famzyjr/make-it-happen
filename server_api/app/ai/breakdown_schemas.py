"""Strict request and response contracts for transient task breakdowns."""

from datetime import date
from typing import Annotated

from pydantic import Field, StringConstraints, field_validator

from .schemas import StrictModel, Warnings

ParentTaskTitle = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)
]
ExistingSubtaskTitle = Annotated[str, StringConstraints(min_length=2, max_length=100)]
SuggestedSubtaskTitle = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)
]


class BreakdownRequest(StrictModel):
    title: ParentTaskTitle = Field(
        examples=["Prepare the Digital Computer Networks assignment"]
    )
    description: str | None = Field(
        default=None,
        max_length=500,
        description="Optional task context, at most 500 characters.",
        examples=["Research data communication and include relevant diagrams."],
    )
    due_date: str | None = Field(
        default=None,
        pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$",
        description="Optional real calendar date in YYYY-MM-DD format.",
        examples=["2026-12-11"],
    )
    existing_subtasks: list[ExistingSubtaskTitle] = Field(
        default_factory=list,
        max_length=8,
        description="Existing subtask titles, unchanged; at most eight titles of 2–100 characters.",
        examples=[["Review the lecturer's instructions"]],
    )

    @field_validator("due_date")
    @classmethod
    def validate_calendar_date(cls, value: str | None) -> str | None:
        if value is not None:
            date.fromisoformat(value)
        return value

    @field_validator("existing_subtasks")
    @classmethod
    def validate_existing_titles(cls, values: list[str]) -> list[str]:
        # Keep each confirmed title byte-for-byte as supplied; only inspect it.
        if any(len(value.strip()) < 2 for value in values):
            raise ValueError("Existing subtask titles must contain at least 2 non-whitespace characters")
        return values


class SuggestedSubtask(StrictModel):
    title: SuggestedSubtaskTitle
    estimated_minutes: int | None = Field(ge=1, le=1440)


class BreakdownResponse(StrictModel):
    subtasks: list[SuggestedSubtask] = Field(max_length=8)
    warnings: Warnings
