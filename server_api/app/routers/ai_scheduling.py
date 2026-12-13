
"""Authenticated AI schedule proposal endpoint."""

from functools import lru_cache

from fastapi import APIRouter, Depends

from .. import schedule_store, task_store
from ..ai.limits import UsageLimiter
from ..ai.provider import GeminiProvider
from ..ai.scheduling import SchedulingService
from ..ai.scheduling_schemas import (
    SchedulePlanningRequest,
    ScheduleProposalResponse,
)
from ..ai.schemas import AuthenticationErrorResponse
from ..config import settings
from ..database import db_session
from ..dependencies import get_current_user
from ..schemas import UserPublic
from .captures import (
    AI_RESPONSES,
    CaptureRoute,
    get_usage_limiter,
)


class SchedulingRoute(CaptureRoute):
    """Apply the same safe request handling as other AI routes."""

    auth_error_code = "invalid_session"

    invalid_request_detail = (
        "Invalid scheduling request. Check the goal, timezone, "
        "and planning duration."
    )

    validation_fields = (
        "body",
        "goal",
        "timezone",
        "planning_days",
    )

    outcome_label = "ai_schedule"


router = APIRouter(
    prefix="/schedules",
    tags=["AI scheduling"],
    route_class=SchedulingRoute,
)


@lru_cache
def get_scheduling_service() -> SchedulingService:
    """Create and reuse the configured Gemini scheduling service."""

    return SchedulingService(GeminiProvider(settings))


@router.post(
    "/plan",
    response_model=ScheduleProposalResponse,
    summary="Generate an AI schedule proposal",
    description=(
        "Generate a proposed schedule using the authenticated user's "
        "incomplete tasks and existing schedule. Dates are interpreted "
        "in the supplied timezone. The proposal is not saved until "
        "the user explicitly approves it."
    ),
    responses={
        401: {
            "model": AuthenticationErrorResponse,
            "description": "Missing, invalid or expired session",
        },
        **AI_RESPONSES,
    },
)
async def plan_schedule(
    payload: SchedulePlanningRequest,
    current_user: UserPublic = Depends(get_current_user),
    service: SchedulingService = Depends(get_scheduling_service),
    limiter: UsageLimiter = Depends(get_usage_limiter),
) -> ScheduleProposalResponse:
    """Generate a schedule proposal without persisting it."""

    # Enforce the per-user AI usage limit.
    limiter.acquire(current_user.id)

    # Retrieve only this user's tasks and existing schedules.
    with db_session() as db:
        tasks = task_store.list_tasks(db, current_user.id)
        schedules = schedule_store.list_schedules(db, current_user.id)

    # Ask the scheduling service to generate a validated proposal.
    return await service.propose(
        payload,
        tasks=tasks,
        schedules=schedules,
    )
