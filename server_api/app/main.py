
"""FastAPI application entry point."""

import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import __version__, database, migrations
from .client_ip import TrustedProxyClientIPMiddleware
from .config import settings
from .database import cleanup_expired_rows
from .routers import (
    auth,
    captures,
    do_next,
    task_breakdown,
    tasks,
    schedules,
    ai_scheduling,
)


logger = logging.getLogger(__name__)
CLEANUP_INTERVAL_SECONDS = 15 * 60


async def _cleanup_loop() -> None:
    while True:
        await asyncio.sleep(CLEANUP_INTERVAL_SECONDS)
        worker = asyncio.create_task(asyncio.to_thread(cleanup_expired_rows))
        try:
            await asyncio.shield(worker)
        except asyncio.CancelledError:
            # Let the bounded database batch finish before application shutdown.
            with suppress(Exception):
                await worker
            raise
        except Exception:
            # Cleanup is best-effort; avoid logging driver errors that may expose DSNs.
            logger.warning("Periodic expired-session cleanup failed.")


@asynccontextmanager
async def lifespan(application: FastAPI):
    """Initialize application resources during startup."""
    try:
        migrations.run(database.connect, "check")
    except migrations.MigrationError:
        # ASGI servers log the lifespan traceback. Driver errors can contain DSN details.
        raise RuntimeError("Could not initialize the application database.") from None

    try:
        cleanup_expired_rows()
    except Exception:
        # Startup remains available when best-effort retention cleanup fails.
        logger.warning("Startup expired-session cleanup failed.")

    cleanup_task = asyncio.create_task(_cleanup_loop())
    application.state.cleanup_task = cleanup_task
    try:
        yield
    finally:
        cleanup_task.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup_task
        application.state.cleanup_task = None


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


# Uvicorn proxy-header processing is disabled in deployment; only this middleware
# interprets X-Forwarded-For, and only when the direct peer is explicitly trusted.
app.add_middleware(
    TrustedProxyClientIPMiddleware,
    trusted_proxy_networks=settings.trusted_proxy_networks,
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
