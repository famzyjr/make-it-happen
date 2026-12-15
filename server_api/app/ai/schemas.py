"""Strict capture and draft contracts, independent of database schemas."""

import ipaddress
from datetime import date
from typing import Annotated
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    ValidationInfo,
    field_validator,
)

from .capture_limits import MAX_SOURCE_CHARACTERS

MAX_DRAFT_SUBTASKS = 5
MAX_DRAFT_RESOURCES = 3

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


class DraftSubtask(StrictModel):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)
    ]
    estimated_minutes: int | None = Field(default=None, ge=1, le=1440)


class ResourceSuggestion(StrictModel):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)
    ]
    url: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=8, max_length=300, pattern=r"^https://"
        ),
    ]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""

    @field_validator("url")
    @classmethod
    def safe_https_url(cls, value: str) -> str:
        try:
            parsed = urlsplit(value)
            host = (parsed.hostname or "").rstrip(".").casefold()
            port = parsed.port
        except ValueError:
            raise ValueError("Use an absolute HTTPS URL") from None
        if (
            parsed.scheme != "https"
            or not host
            or "." not in host
            or parsed.username is not None
            or parsed.password is not None
            or port is not None and not 0 < port < 65536
        ):
            raise ValueError("Use an absolute HTTPS URL")
        try:
            ipaddress.ip_address(host)
        except ValueError:
            return value
        raise ValueError("Use a public website name, not an IP address")


class TaskDraft(StrictModel):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=100)
    ]
    description: str = Field(max_length=500)
    due_date: str | None = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    warnings: Warnings
    subtasks: list[DraftSubtask] = Field(
        default_factory=list, max_length=MAX_DRAFT_SUBTASKS
    )
    resources: list[ResourceSuggestion] = Field(
        default_factory=list, max_length=MAX_DRAFT_RESOURCES
    )

    @field_validator("due_date")
    @classmethod
    def calendar_date(cls, value: str | None) -> str | None:
        if value is not None:
            date.fromisoformat(value)
        return value

    @field_validator("subtasks", mode="before")
    @classmethod
    def clean_subtasks(cls, value: object, info: ValidationInfo) -> object:
        """Drop malformed or duplicate AI steps instead of failing the whole capture."""
        if value is None:
            return []
        if not isinstance(value, list):
            return value
        parent_key = str(info.data.get("title", "")).casefold().strip()
        cleaned: list[DraftSubtask] = []
        seen = {parent_key}
        for item in value:
            try:
                subtask = DraftSubtask.model_validate(item)
            except (ValidationError, TypeError):
                continue
            key = subtask.title.casefold().strip()
            if not any(character.isalnum() for character in key) or key in seen:
                continue
            seen.add(key)
            cleaned.append(subtask)
            if len(cleaned) == MAX_DRAFT_SUBTASKS:
                break
        return cleaned

    @field_validator("resources", mode="before")
    @classmethod
    def clean_resources(cls, value: object) -> object:
        """Keep only safe, unique HTTPS links; link suggestions stay optional."""
        if value is None:
            return []
        if not isinstance(value, list):
            return value
        cleaned: list[ResourceSuggestion] = []
        seen: set[str] = set()
        for item in value:
            try:
                resource = ResourceSuggestion.model_validate(item)
            except (ValidationError, TypeError):
                continue
            key = resource.url.rstrip("/").casefold()
            if key in seen:
                continue
            seen.add(key)
            cleaned.append(resource)
            if len(cleaned) == MAX_DRAFT_RESOURCES:
                break
        return cleaned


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
