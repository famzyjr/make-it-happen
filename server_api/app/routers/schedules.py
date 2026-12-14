"""Authenticated, owner-scoped schedule CRUD routes."""

import logging
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from starlette.requests import Request

from .. import schedule_store
from ..database import db_session
from ..dependencies import get_current_user
from ..schemas import UserPublic
from ..schedule_schemas import (
    Schedule,
    ScheduleBatchCreate,
    ScheduleConflictItem,
    ScheduleConflictResponse,
    ScheduleCreate,
    ScheduleInternalErrorResponse,
    ScheduleList,
    ScheduleMessageError,
    SchedulePatch,
    ScheduleValidationErrorResponse,
)


logger = logging.getLogger(__name__)
SCHEDULE_CONFLICT_DETAIL = "The requested schedule overlaps another calendar block."
SCHEDULING_CONFLICT_GUIDANCE = (
    "Intervals are half-open [start_time, end_time), so adjacent blocks are allowed. "
    "New blocks and changed intervals that overlap saved blocks are rejected; existing "
    "historical overlaps are preserved, and non-time edits may leave their interval "
    "unchanged. A 409 response contains a human-readable detail, code `schedule_conflict`, "
    "and conflicts with the conflicting interval plus the owner's saved schedule_id or "
    "proposal item indexes; event titles and foreign records are never included. "
    "On 409, clients should retain the proposal for review. After an ambiguous network "
    "failure, reload GET /api/schedules before deciding whether to resubmit; do not "
    "automatically retry POST requests."
)


def _validation_response(error: RequestValidationError) -> JSONResponse:
    issues = []
    for issue in error.errors():
        location = ".".join(str(part) for part in issue.get("loc", ()))
        issues.append({"field": location, "message": "Invalid value."})
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content=ScheduleValidationErrorResponse(
            detail="Invalid schedule request.",
            code="validation_error",
            errors=issues,
        ).model_dump(mode="json"),
    )


def _conflict_response(error: schedule_store.ScheduleConflictError) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content=ScheduleConflictResponse(
            detail=SCHEDULE_CONFLICT_DETAIL,
            conflicts=[ScheduleConflictItem(**item) for item in error.conflicts],
        ).model_dump(mode="json"),
    )


class ScheduleRoute(APIRoute):
    """Sanitize failures only for regular schedule CRUD operations."""

    def get_route_handler(self):
        original_handler = super().get_route_handler()

        async def safe_handler(request: Request):
            try:
                return await original_handler(request)
            except HTTPException:
                raise
            except RequestValidationError as error:
                return _validation_response(error)
            except schedule_store.ScheduleConflictError as error:
                return _conflict_response(error)
            except schedule_store.ScheduleTaskNotFound:
                return JSONResponse(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    content=ScheduleValidationErrorResponse(
                        detail="Task reference is invalid.",
                        code="invalid_task_reference",
                    ).model_dump(mode="json"),
                )
            except schedule_store.ScheduleOwnerNotFound:
                return JSONResponse(
                    status_code=status.HTTP_404_NOT_FOUND,
                    content=ScheduleMessageError(
                        detail="Schedule not found."
                    ).model_dump(mode="json"),
                )
            except ValueError:
                return JSONResponse(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    content=ScheduleValidationErrorResponse(
                        detail="Schedule time range is invalid.",
                        code="invalid_schedule",
                    ).model_dump(mode="json"),
                )
            # Endpoint context managers commit inside original_handler, so this
            # boundary also sanitizes failures raised during transaction exit.
            except Exception as error:
                logger.error(
                    "Schedule request failed unexpectedly.",
                    extra={"error_type": type(error).__name__},
                )
                return JSONResponse(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    content=ScheduleInternalErrorResponse(
                        detail="The schedule operation could not be completed."
                    ).model_dump(mode="json"),
                )

        return safe_handler


ERROR_RESPONSES = {
    401: {
        "model": ScheduleMessageError,
        "description": "Missing, invalid or expired bearer session.",
        "headers": {
            "WWW-Authenticate": {
                "description": "Bearer authentication challenge.",
                "schema": {"type": "string"},
            }
        },
    },
    404: {
        "model": ScheduleMessageError,
        "description": "Schedule not found or not owned by this account.",
    },
    409: {
        "model": ScheduleConflictResponse,
        "description": "The proposed interval overlaps another calendar block.",
    },
    422: {
        "model": ScheduleValidationErrorResponse,
        "description": "Invalid request or task reference; values are not echoed.",
    },
    500: {
        "model": ScheduleInternalErrorResponse,
        "description": "Unexpected schedule operation failure; diagnostics are omitted.",
    },
}

router = APIRouter(
    prefix="/schedules",
    tags=["schedules"],
    route_class=ScheduleRoute,
)

CurrentUser = Annotated[UserPublic, Depends(get_current_user)]


def require_schedule(schedule: Schedule | None) -> Schedule:
    """Return a schedule or raise a non-disclosing not-found response."""

    if schedule is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Schedule not found.",
        )
    return schedule


@router.get(
    "",
    response_model=ScheduleList,
    summary="List the current account's schedules",
    responses={401: ERROR_RESPONSES[401], 500: ERROR_RESPONSES[500]},
)
def list_schedules(current_user: CurrentUser) -> ScheduleList:
    """Return schedules belonging only to the authenticated user."""

    with db_session() as db:
        return ScheduleList(items=schedule_store.list_schedules(db, current_user.id))


@router.post(
    "/batch",
    response_model=ScheduleList,
    status_code=status.HTTP_201_CREATED,
    summary="Approve and save AI-generated schedule sessions",
    description=(
        "Atomically save an approved proposal. No item is saved when a conflict "
        "is returned. " + SCHEDULING_CONFLICT_GUIDANCE
    ),
    responses={
        401: ERROR_RESPONSES[401],
        409: ERROR_RESPONSES[409],
        422: ERROR_RESPONSES[422],
        500: ERROR_RESPONSES[500],
    },
)
def approve_schedule_batch(
    payload: ScheduleBatchCreate,
    current_user: CurrentUser,
) -> ScheduleList:
    """Validate and atomically save an approved batch."""

    schedule_payloads = [
        ScheduleCreate(
            **item.model_dump(mode="json", exclude={"source"}),
            source="AI",
        )
        for item in payload.items
    ]
    with db_session() as db:
        return ScheduleList(
            items=schedule_store.create_schedules(
                db,
                current_user.id,
                schedule_payloads,
            )
        )


@router.get(
    "/{schedule_id}",
    response_model=Schedule,
    summary="Get an individual schedule",
    responses={
        401: ERROR_RESPONSES[401],
        404: ERROR_RESPONSES[404],
        422: ERROR_RESPONSES[422],
        500: ERROR_RESPONSES[500],
    },
)
def get_schedule(schedule_id: UUID, current_user: CurrentUser) -> Schedule:
    """Retrieve one schedule owned by the authenticated user."""

    with db_session() as db:
        return require_schedule(
            schedule_store.get_schedule(db, current_user.id, str(schedule_id))
        )


@router.post(
    "",
    response_model=Schedule,
    status_code=status.HTTP_201_CREATED,
    summary="Create a schedule",
    description="Create a new block subject to the shared calendar conflict policy. " + SCHEDULING_CONFLICT_GUIDANCE,
    responses={
        401: ERROR_RESPONSES[401],
        409: ERROR_RESPONSES[409],
        422: ERROR_RESPONSES[422],
        500: ERROR_RESPONSES[500],
    },
)
def create_schedule(payload: ScheduleCreate, current_user: CurrentUser) -> Schedule:
    """Create a conflict-free schedule for the authenticated user."""

    with db_session() as db:
        return schedule_store.create_schedule(db, current_user.id, payload)


@router.patch(
    "/{schedule_id}",
    response_model=Schedule,
    summary="Update a schedule",
    description=(
        "Update supplied fields. A time/date change is checked against other "
        "blocks; non-time edits that leave the effective interval unchanged are "
        "allowed. " + SCHEDULING_CONFLICT_GUIDANCE
    ),
    responses={
        401: ERROR_RESPONSES[401],
        404: ERROR_RESPONSES[404],
        409: ERROR_RESPONSES[409],
        422: ERROR_RESPONSES[422],
        500: ERROR_RESPONSES[500],
    },
)
def update_schedule(
    schedule_id: UUID,
    payload: SchedulePatch,
    current_user: CurrentUser,
) -> Schedule:
    """Update supplied fields on an owned schedule."""

    with db_session() as db:
        return require_schedule(
            schedule_store.update_schedule(
                db,
                current_user.id,
                str(schedule_id),
                payload,
            )
        )


@router.delete(
    "/{schedule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an individual schedule",
    responses={
        401: ERROR_RESPONSES[401],
        404: ERROR_RESPONSES[404],
        422: ERROR_RESPONSES[422],
        500: ERROR_RESPONSES[500],
    },
)
def delete_schedule(schedule_id: UUID, current_user: CurrentUser) -> Response:
    """Delete one schedule belonging to the authenticated user."""

    with db_session() as db:
        deleted = schedule_store.delete_schedule(
            db,
            current_user.id,
            str(schedule_id),
        )
        if not deleted:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Schedule not found.",
            )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "",
    summary="Delete all schedules for the current account",
    responses={401: ERROR_RESPONSES[401], 500: ERROR_RESPONSES[500]},
)
def delete_all_schedules(current_user: CurrentUser) -> dict[str, int]:
    """Delete only the authenticated user's schedules."""

    with db_session() as db:
        deleted_count = schedule_store.delete_all_schedules(db, current_user.id)
    return {"deleted_count": deleted_count}
