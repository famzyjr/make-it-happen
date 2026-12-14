"""Strict capture and draft contracts, independent of database schemas."""

from datetime import date
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, field_validator

from .capture_limits import MAX_SOURCE_CHARACTERS

IANA_TIMEZONES = frozenset(available_timezones()) - {"localtime", "posixrules"}


def validate_iana_timezone(value: str) -> str:
    if value not in IANA_TIMEZONES:
        raise ValueError("Use a supported IANA timezone")
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("Use a supported IANA timezone") from None
    return value


CaptureTimezone = Annotated[
    str, Field(min_length=1, max_length=100, examples=["Africa/Lagos"]),
    AfterValidator(validate_iana_timezone),
]


class StrictModel(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class ExtractRequest(StrictModel):
    text: str = Field(
        min_length=1, max_length=MAX_SOURCE_CHARACTERS,
        examples=["Prepare the showcase by Thursday. Bring the demo phone."],
    )
    timezone: CaptureTimezone

    @field_validator("text")
    @classmethod
    def nonblank_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Text must not be blank")
        return value


WarningText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]
Warnings = Annotated[list[WarningText], Field(max_length=5)]


class TaskDraft(StrictModel):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)
    ]
    description: str = Field(max_length=500)
    due_date: str | None = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    warnings: Warnings

    @field_validator("due_date")
    @classmethod
    def calendar_date(cls, value: str | None) -> str | None:
        if value is not None:
            date.fromisoformat(value)
        return value


class ExtractionResponse(StrictModel):
    drafts: list[TaskDraft] = Field(max_length=5)
    warnings: Warnings


class AIErrorResponse(StrictModel):
    detail: str
    code: str


class SafeValidationDetail(StrictModel):
    loc: list[str | int]
    msg: str
    type: str


class SafeValidationResponse(StrictModel):
    detail: list[SafeValidationDetail]
    code: str


class AuthenticationErrorResponse(StrictModel):
    detail: str
