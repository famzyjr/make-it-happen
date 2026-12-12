
"""FastAPI application entry point."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import __version__
from .config import settings
from .database import init_db
from .routers import (
    auth,
    captures,
    do_next,
    task_breakdown,
    tasks,
    schedules,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title=f"{settings.app_name} API",
    description=(
        "Authentication, task and schedule management, "
        "reviewable AI suggestions and deterministic "
        "next-action recommendations for Make It Happen."
    ),
    version=__version__,
    lifespan=lifespan,
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],
)


# Register API routers.

app.include_router(auth.router, prefix=settings.api_prefix)
app.include_router(captures.router, prefix=settings.api_prefix)

# Register literal task routes before dynamic task detail routes.
app.include_router(do_next.router, prefix=settings.api_prefix)
app.include_router(task_breakdown.router, prefix=settings.api_prefix)

app.include_router(tasks.router, prefix=settings.api_prefix)
app.include_router(schedules.router, prefix=settings.api_prefix)


# Health-check endpoints.

@app.get("/", tags=["health"])
def root() -> dict[str, str]:
    return {
        "name": settings.app_name,
        "status": "ok",
    }


@app.get("/health", tags=["health"])
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "environment": settings.environment,
    }
