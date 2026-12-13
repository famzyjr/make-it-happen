
"""FastAPI application entry point."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import __version__
from .config import settings
from .database import DatabaseError, init_db
from .routers import (
    auth,
    captures,
    do_next,
    task_breakdown,
    tasks,
    schedules,
    ai_scheduling,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize application resources during startup."""
    try:
        init_db()
    except DatabaseError:
        # ASGI servers log the lifespan traceback. Driver errors can contain DSN details.
        raise RuntimeError("Could not initialize the application database.") from None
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


# Configure Cross-Origin Resource Sharing.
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

# Register AI scheduling before regular schedule routes.
app.include_router(ai_scheduling.router, prefix=settings.api_prefix)
app.include_router(schedules.router, prefix=settings.api_prefix)


# Health-check endpoints.

@app.get("/", tags=["health"])
def root() -> dict[str, str]:
    """Return basic API information."""
    return {
        "name": settings.app_name,
        "status": "ok",
    }


@app.get("/health", tags=["health"])
def health() -> dict[str, str]:
    """Check whether the API is responding."""
    return {
        "status": "ok",
        "environment": settings.environment,
    }
