"""Authenticated, transient task suggestions from text."""

import logging
from functools import lru_cache
from time import monotonic

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute

from ..ai.errors import AIError, ERRORS
from ..ai.extraction import ExtractionService
from ..ai.limits import UsageLimiter
from ..ai.provider import GeminiProvider
from ..ai.schemas import (
    AIErrorResponse,
    AuthenticationErrorResponse,
    ExtractRequest,
    ExtractionResponse,
    SafeValidationResponse,
)
from ..config import settings
from ..dependencies import get_current_user
from ..schemas import UserPublic

logger = logging.getLogger(__name__)


class CaptureRoute(APIRoute):
    """Sanitize capture errors locally without changing auth/global handlers."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def safe_handler(request: Request):
            started = monotonic()
            outcome = "completed"
            try:
                return await handler(request)
            except RequestValidationError as exc:
                outcome = "invalid_request"
                details = []
                for error in exc.errors():
                    # Unknown JSON keys can themselves contain capture secrets.
                    loc = [
                        part if isinstance(part, int) or part in ("body", "text", "timezone")
                        else "field"
                        for part in error["loc"]
                    ]
                    details.append({
                        "loc": loc,
                        "msg": "Invalid request field. Check text and timezone requirements.",
                        "type": error["type"],
                    })
                return JSONResponse(
                    status_code=422, content={"detail": details, "code": outcome}
                )
            except AIError as exc:
                outcome = exc.code
                headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after else {}
                return JSONResponse(
                    status_code=exc.status_code,
                    content={"detail": exc.detail, "code": exc.code},
                    headers=headers,
                )
            except HTTPException as exc:
                outcome = f"http_{exc.status_code}"
                raise
            finally:
                logger.info("capture outcome=%s latency_ms=%d", outcome, (monotonic() - started) * 1000)

        return safe_handler


router = APIRouter(prefix="/captures", tags=["captures"], route_class=CaptureRoute)


def get_extraction_service() -> ExtractionService:
    # No SDK client or credential requirement at application import/startup.
    return ExtractionService(GeminiProvider(settings))


@lru_cache
def get_usage_limiter() -> UsageLimiter:
    return UsageLimiter(
        settings.ai_requests_per_window,
        settings.ai_rate_window_seconds,
        settings.ai_rate_max_users,
    )


SUCCESS_EXAMPLE = {
    "drafts": [{
        "title": "Prepare the showcase",
        "description": "Bring the demo phone.",
        "due_date": "2026-12-10",
        "warnings": [],
    }],
    "warnings": [],
}

AI_RESPONSES = {
    status: {
        "model": AIErrorResponse,
        "description": "; ".join(code for code, (value, _) in ERRORS.items() if value == status),
        "content": {"application/json": {"examples": {
            code: {"value": {"detail": detail, "code": code}}
            for code, (value, detail) in ERRORS.items() if value == status
        }}},
    }
    for status in (429, 502, 503, 504)
}


@router.post(
    "/extract",
    response_model=ExtractionResponse,
    summary="Extract reviewable task drafts from text",
    description=(
        "Requires a valid bearer session. Accepts 1–10,000 characters of nonblank text "
        "and an IANA timezone. Returns at most five editable drafts; never saves tasks. "
        "Reference date is derived on the server in the user's timezone. Default AI "
        "timeout: 30 seconds (configurable). Review and confirmation are required before "
        "any separate save. Example uses reference date 2026-12-08."
    ),
    responses={
        200: {"content": {"application/json": {"examples": {
            "drafts": {"value": SUCCESS_EXAMPLE},
            "no_action": {"value": {"drafts": [], "warnings": []}},
        }}}},
        401: {"model": AuthenticationErrorResponse, "description": "Missing, invalid or expired session"},
        422: {"model": SafeValidationResponse, "description": "Invalid request; sensitive input is omitted"},
        **AI_RESPONSES,
    },
)
async def extract(
    payload: ExtractRequest,
    current_user: UserPublic = Depends(get_current_user),
    service: ExtractionService = Depends(get_extraction_service),
    limiter: UsageLimiter = Depends(get_usage_limiter),
) -> ExtractionResponse:
    limiter.acquire(current_user.id)
    return await service.extract(payload)
