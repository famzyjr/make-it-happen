"""Authenticated task CRUD routes."""

import sqlite3
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel

from .. import task_store
from ..database import db_session
from ..dependencies import get_current_user
from ..schemas import UserPublic
from ..task_schemas import (
    MAX_SUBTASKS,
    SubtaskAppend,
    SubtaskChanges,
    SubtaskCreate,
    SubtaskPatch,
    Task,
    TaskChanges,
    TaskCreate,
    TaskList,
    TaskPatch,
)


class TaskValidationDetail(BaseModel):
    loc: list[str | int]
    msg: str
    type: str


class TaskValidationResponse(BaseModel):
    detail: list[TaskValidationDetail]


class TaskError(BaseModel):
    detail: str


class SubtaskCapacityError(TaskError):
    code: str


CAPACITY_ERROR = SubtaskCapacityError(
    detail=f"A task can have at most {MAX_SUBTASKS} subtasks.",
    code="subtask_capacity_exceeded",
)


VALIDATION_FIELDS = (
    {"body", "path", "task_id", "subtask_id"}
    | TaskCreate.model_fields.keys()
    | TaskChanges.__annotations__.keys()
    | SubtaskCreate.model_fields.keys()
    | SubtaskChanges.__annotations__.keys()
)


class TaskRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            try:
                return await handler(request)
            except RequestValidationError as exc:
                # FastAPI's default errors include input values and unknown field names.
                # Retain the validation envelope without echoing user-supplied text.
                return JSONResponse(
                    status_code=422,
                    content={"detail": [
                        {
                            "loc": [
                                part for part in error["loc"]
                                if isinstance(part, int) or part in VALIDATION_FIELDS
                            ],
                            "msg": "Invalid task request field.",
                            "type": error["type"],
                        }
                        for error in exc.errors()
                    ]},
                )
            except sqlite3.Error:
                return JSONResponse(status_code=500, content={"detail": "Task database operation failed."})

        return handle


router = APIRouter(
    prefix="/tasks",
    tags=["tasks"],
    route_class=TaskRoute,
    responses={
        401: {"model": TaskError, "description": "Missing, invalid, expired or revoked bearer session"},
        500: {"model": TaskError, "description": "Task database operation failed"},
    },
)
VALIDATION = {422: {"model": TaskValidationResponse, "description": "Invalid request"}}
TASK_BY_ID = {404: {"model": TaskError, "description": "Task not found"}, **VALIDATION}
SUBTASK_BY_ID = {404: {"model": TaskError, "description": "Task or subtask not found"}, **VALIDATION}

CurrentUser = Annotated[UserPublic, Depends(get_current_user)]


def require_task(task: Task | None) -> Task:
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")
    return task


def require_subtask_parent(task: Task | None) -> Task:
    if task is None:
        raise HTTPException(status_code=404, detail="Task or subtask not found.")
    return task


@router.get("", summary="List the current account's tasks")
def list_tasks(current_user: CurrentUser) -> TaskList:
    """Return tasks by newest creation time, then ascending ID, with steps ordered by position."""
    with db_session() as db:
        return TaskList(items=task_store.list_tasks(db, current_user.id))


@router.get("/{task_id}", responses=TASK_BY_ID, summary="Get a task with its ordered steps")
def get_task(task_id: UUID, current_user: CurrentUser) -> Task:
    with db_session() as db:
        return require_task(task_store.get_task(db, current_user.id, str(task_id)))


@router.post("", status_code=201, responses=VALIDATION, summary="Create a task and its confirmed steps")
def create_task(
    payload: Annotated[TaskCreate, Body(examples=[{
        "title": "Prepare showcase", "due_date": "2026-12-11",
        "subtasks": [{"title": "Draft the outline", "estimated_minutes": 15}],
    }])],
    current_user: CurrentUser,
) -> Task:
    """Create one task atomically with up to eight initially incomplete, zero-indexed steps."""
    # Commit or roll back before FastAPI builds the response.
    with db_session() as db:
        return task_store.create_task(db, current_user.id, payload)


@router.patch("/{task_id}", responses=TASK_BY_ID, summary="Edit, complete or reopen a task")
def update_task(
    task_id: UUID,
    payload: Annotated[TaskPatch, Body(examples=[{"priority": "high", "estimated_minutes": 45}, {"status": "completed"}])],
    current_user: CurrentUser,
) -> Task:
    """Update only supplied fields and refresh updated_at.

    Null clears a due date or estimate. Completing a task sets completed_at once.
    Reopening clears it. Both operations preserve step state.
    """
    with db_session() as db:
        return require_task(task_store.update_task(db, current_user.id, str(task_id), payload))


@router.delete("/{task_id}", status_code=204, responses=TASK_BY_ID, summary="Delete a task and its steps")
def delete_task(task_id: UUID, current_user: CurrentUser) -> Response:
    """Cascade to the task's steps and return an empty response."""
    with db_session() as db:
        if not task_store.delete_task(db, current_user.id, str(task_id)):
            raise HTTPException(status_code=404, detail="Task not found.")
    return Response(status_code=204)


@router.post(
    "/{task_id}/subtasks",
    status_code=201,
    response_model=Task,
    responses={
        **TASK_BY_ID,
        409: {
            "model": SubtaskCapacityError,
            "description": "The batch exceeds remaining capacity. No subtasks were added.",
            "content": {"application/json": {"example": CAPACITY_ERROR.model_dump()}},
        },
    },
    summary="Append confirmed steps to a task",
)
def append_subtasks(
    task_id: UUID,
    payload: Annotated[SubtaskAppend, Body(examples=[{
        "subtasks": [{"title": "Rehearse the walkthrough", "estimated_minutes": 20}],
    }])],
    current_user: CurrentUser,
) -> Task | JSONResponse:
    """Save one to eight confirmed steps as a single batch, up to eight total.

    New steps start incomplete after the greatest occupied position, in input order.
    A successful append refreshes parent updated_at and returns the full ordered task.
    """
    try:
        with db_session() as db:
            return require_task(task_store.append_subtasks(db, current_user.id, str(task_id), payload.subtasks))
    except task_store.SubtaskCapacityExceeded:
        return JSONResponse(status_code=409, content=CAPACITY_ERROR.model_dump())


@router.patch(
    "/{task_id}/subtasks/{subtask_id}",
    responses=SUBTASK_BY_ID,
    summary="Edit, complete or reopen a step",
)
def update_subtask(
    task_id: UUID,
    subtask_id: UUID,
    payload: Annotated[SubtaskPatch, Body(examples=[
        {"title": "Rehearse on a phone", "estimated_minutes": 10, "completed": True},
        {"estimated_minutes": None},
        {"completed": False},
    ])],
    current_user: CurrentUser,
) -> Task:
    """Update only supplied fields and refresh parent updated_at.

    Null clears the estimate. True records completion in UTC if incomplete.
    False clears completion. Parent completion is independent.
    """
    with db_session() as db:
        return require_subtask_parent(
            task_store.update_subtask(db, current_user.id, str(task_id), str(subtask_id), payload),
        )


@router.delete(
    "/{task_id}/subtasks/{subtask_id}",
    responses=SUBTASK_BY_ID,
    summary="Delete a step and return its task",
)
def delete_subtask(task_id: UUID, subtask_id: UUID, current_user: CurrentUser) -> Task:
    """Remove one step, preserve other positions and refresh parent updated_at."""
    with db_session() as db:
        return require_subtask_parent(
            task_store.delete_subtask(db, current_user.id, str(task_id), str(subtask_id)),
        )
