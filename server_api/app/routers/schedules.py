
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
)
def list_schedules(current_user: CurrentUser) -> ScheduleList:
    """Return schedules belonging only to the authenticated user."""

    with db_session() as db:
        return ScheduleList(
            items=schedule_store.list_schedules(db, current_user.id)
        )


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
