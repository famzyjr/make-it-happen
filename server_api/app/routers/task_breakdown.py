"""Authenticated task suggestion routes; breakdown itself never persists data."""

from functools import lru_cache
from typing import Annotated

from fastapi import APIRouter, Depends

from ..ai.breakdown import MAX_SUBTASKS, BreakdownService
from ..ai.breakdown_schemas import BreakdownRequest, BreakdownResponse
from ..ai.limits import UsageLimiter
from ..ai.provider import GeminiProvider
from ..ai.schemas import AIErrorResponse, SafeValidationResponse
from ..config import settings
from ..dependencies import get_current_user
from ..schemas import UserPublic
from .captures import AI_RESPONSES, CaptureRoute, get_usage_limiter


class BreakdownRoute(CaptureRoute):
    auth_error_code = "invalid_session"
    invalid_request_detail = "Invalid request field. Check task and existing-subtask requirements."
    validation_fields = ("body", "title", "description", "due_date", "existing_subtasks")
    outcome_label = "task_breakdown"


router = APIRouter(prefix="/tasks", tags=["tasks"], route_class=BreakdownRoute)


@lru_cache
def get_breakdown_service() -> BreakdownService:
    # Share the configured Gemini adapter, isolated worker, and lifecycle limits.
    return BreakdownService(GeminiProvider(settings))


SUCCESS_EXAMPLE = {
    "subtasks": [
        {"title": "Research early data communication technologies", "estimated_minutes": 25},
        {"title": "Create a chronological outline of internet development", "estimated_minutes": 20},
        {"title": "Sketch relevant network and communication diagrams", "estimated_minutes": 20},
        {"title": "Write and review the final assignment", "estimated_minutes": 45},
    ],
    "warnings": [],
}
EMPTY_EXAMPLE = {"subtasks": [], "warnings": []}


@router.post(
    "/breakdown",
    response_model=BreakdownResponse,
    summary="Generate editable steps for a new or existing task",
    description=(
        "Requires a valid opaque bearer session. Accepts an unsaved parent task and "
        "up to eight existing subtask titles. Returns suggestions only; this endpoint "
        "does not look up or persist a task or subtask. Suggestions must be reviewed "
        "and explicitly saved through the separate task/subtask APIs. The eight-step "
        "maximum is enforced again when confirmed steps are persisted."
    ),
    responses={
        200: {"content": {"application/json": {"examples": {
            "suggestions": {"value": SUCCESS_EXAMPLE},
            "empty": {"value": EMPTY_EXAMPLE},
        }}}},
        401: {
            "model": AIErrorResponse,
            "description": "Missing, invalid, or expired session",
            "content": {"application/json": {"examples": {
                "invalid_session": {"value": {
                    "detail": "Invalid or expired session", "code": "invalid_session"
                }}
            }}},
        },
        422: {
            "model": SafeValidationResponse,
            "description": "Invalid task or existing-subtask fields; input is omitted",
            "content": {"application/json": {"examples": {
                "invalid_request": {"value": {
                    "detail": [{
                        "loc": ["body", "title"],
                        "msg": "Invalid request field. Check task and existing-subtask requirements.",
                        "type": "string_too_short",
                    }],
                    "code": "invalid_request",
                }}
            }}},
        },
        **AI_RESPONSES,
    },
)
async def breakdown(
    payload: BreakdownRequest,
    current_user: Annotated[UserPublic, Depends(get_current_user)],
    service: Annotated[BreakdownService, Depends(get_breakdown_service)],
    limiter: Annotated[UsageLimiter, Depends(get_usage_limiter)],
) -> BreakdownResponse:
    remaining_capacity = MAX_SUBTASKS - len(payload.existing_subtasks)
    if remaining_capacity <= 0:
        return BreakdownResponse(subtasks=[], warnings=[])

    limiter.acquire(current_user.id)
    return await service.breakdown(payload)
