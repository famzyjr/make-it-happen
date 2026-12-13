
"""Authenticated, owner-scoped schedule CRUD routes."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status

from .. import schedule_store
from ..database import db_session
from ..dependencies import get_current_user
from ..schemas import UserPublic
from ..schedule_schemas import (
    Schedule,
    ScheduleBatchCreate,
    ScheduleCreate,
    ScheduleList,
    SchedulePatch,
)


router = APIRouter(
    prefix="/schedules",
    tags=["schedules"],
)

CurrentUser = Annotated[UserPublic, Depends(get_current_user)]


def require_schedule(schedule: Schedule | None) -> Schedule:
    """Return a schedule or raise a not-found response."""

    if schedule is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Schedule not found.",
        )

    return schedule


def schedules_overlap(first, second) -> bool:
    """Check whether two sessions overlap on the same date."""

    return (
        first.date == second.date
        and first.start_time < second.end_time
        and first.end_time > second.start_time
    )


@router.get(
    "",
    response_model=ScheduleList,
    summary="List the current account's schedules",
)
def list_schedules(current_user: CurrentUser) -> ScheduleList:
    """Return schedules belonging only to the authenticated user."""

    with db_session() as db:
        return ScheduleList(
            items=schedule_store.list_schedules(db, current_user.id)
        )


@router.post(
    "/batch",
    response_model=ScheduleList,
    status_code=status.HTTP_201_CREATED,
    summary="Approve and save AI-generated schedule sessions",
)
def approve_schedule_batch(
    payload: ScheduleBatchCreate,
    current_user: CurrentUser,
) -> ScheduleList:
    """Validate and save an approved batch of AI schedule sessions."""

    with db_session() as db:
        # Retrieve only this user's existing calendar sessions.
        existing_schedules = schedule_store.list_schedules(
            db,
            current_user.id,
        )

        # Check proposed sessions against the existing calendar.
        for item in payload.items:
            if any(
                schedules_overlap(item, existing)
                for existing in existing_schedules
            ):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        f"'{item.title}' overlaps with an existing "
                        "calendar session."
                    ),
                )

        # Check for conflicts within the proposed batch.
        for index, item in enumerate(payload.items):
            for other in payload.items[index + 1:]:
                if schedules_overlap(item, other):
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=(
                            f"'{item.title}' overlaps with "
                            f"'{other.title}' in the proposal."
                        ),
                    )

        # Save the approved sessions.
        # The backend controls the source value.
        saved_schedules = []

        for item in payload.items:
            schedule_payload = ScheduleCreate(
                **item.model_dump(
                    mode="json",
                    exclude={"source"},
                ),
                source="AI",
            )

            saved = schedule_store.create_schedule(
                db,
                current_user.id,
                schedule_payload,
            )

            saved_schedules.append(saved)

        return ScheduleList(items=saved_schedules)


@router.get(
    "/{schedule_id}",
    response_model=Schedule,
    summary="Get an individual schedule",
)
def get_schedule(
    schedule_id: UUID,
    current_user: CurrentUser,
) -> Schedule:
    """Retrieve one schedule owned by the authenticated user."""

    with db_session() as db:
        schedule = schedule_store.get_schedule(
            db,
            current_user.id,
            str(schedule_id),
        )

        return require_schedule(schedule)


@router.post(
    "",
    response_model=Schedule,
    status_code=status.HTTP_201_CREATED,
    summary="Create a schedule",
)
def create_schedule(
    payload: ScheduleCreate,
    current_user: CurrentUser,
) -> Schedule:
    """Create a schedule for the authenticated user."""

    with db_session() as db:
        return schedule_store.create_schedule(
            db,
            current_user.id,
            payload,
        )


@router.patch(
    "/{schedule_id}",
    response_model=Schedule,
    summary="Update a schedule",
)
def update_schedule(
    schedule_id: UUID,
    payload: SchedulePatch,
    current_user: CurrentUser,
) -> Schedule:
    """Update supplied fields on an owned schedule."""

    try:
        with db_session() as db:
            schedule = schedule_store.update_schedule(
                db,
                current_user.id,
                str(schedule_id),
                payload,
            )

            return require_schedule(schedule)

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(error),
        ) from error


@router.delete(
    "/{schedule_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an individual schedule",
)
def delete_schedule(
    schedule_id: UUID,
    current_user: CurrentUser,
) -> Response:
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
)
def delete_all_schedules(
    current_user: CurrentUser,
) -> dict[str, int]:
    """Delete only the authenticated user's schedules."""

    with db_session() as db:
        deleted_count = schedule_store.delete_all_schedules(
            db,
            current_user.id,
        )

    return {"deleted_count": deleted_count}
