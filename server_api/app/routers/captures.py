"""Authenticated, transient task suggestions from text, images or documents."""

import logging
from functools import lru_cache
from time import monotonic

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute

from ..ai.capture_limits import MAX_PDF_PAGES, MAX_SOURCE_CHARACTERS, MAX_UPLOAD_BYTES
from ..ai.errors import AIError, ERRORS, PDF_ERRORS
from ..ai.extraction import ExtractionService
from ..ai.images import MAX_IMAGE_PIXELS
from ..ai.limits import UsageLimiter
from ..ai.provider import GeminiProvider
from ..ai.schemas import (
    AIErrorResponse,
    AuthenticationErrorResponse,
    ExtractRequest,
    ExtractionResponse,
    SafeValidationResponse,
)
from ..ai.uploads import TIMEZONE_ADAPTER, read_capture_upload
from ..config import settings
from ..dependencies import get_current_user
from ..schemas import UserPublic

logger = logging.getLogger(__name__)


class CaptureRoute(APIRoute):
    """Sanitize AI route errors locally without changing auth/global handlers."""

    auth_error_code = None
    invalid_request_detail = "Invalid request field. Check text and timezone requirements."
    validation_fields = ("body", "text", "timezone")
    outcome_label = "capture"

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
                        part if isinstance(part, int) or part in self.validation_fields
                        else "field"
                        for part in error["loc"]
                    ]
                    details.append({
                        "loc": loc,
                        "msg": self.invalid_request_detail,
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
                if exc.status_code == 401 and self.auth_error_code:
                    return JSONResponse(
                        status_code=401,
                        content={"detail": exc.detail, "code": self.auth_error_code},
                        headers=exc.headers,
                    )
                raise
            finally:
                logger.info(
                    "%s outcome=%s latency_ms=%d", self.outcome_label, outcome,
                    (monotonic() - started) * 1000,
                )

        return safe_handler


class FileCaptureRoute(CaptureRoute):
    auth_error_code = "invalid_session"


router = APIRouter(prefix="/captures", tags=["captures"], route_class=CaptureRoute)
file_router = APIRouter(route_class=FileCaptureRoute)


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
        "subtasks": [
            {"title": "Charge the demo phone", "estimated_minutes": 10},
            {"title": "Rehearse the walkthrough", "estimated_minutes": 30},
        ],
        "resources": [{
            "title": "How to make a great presentation",
            "url": "https://www.ted.com/playlists/574/how_to_make_a_great_presentation",
            "reason": "Practical advice for structuring and rehearsing a short talk.",
        }],
    }],
    "warnings": [],
}

def error_responses(*statuses: int, include_pdf: bool = False) -> dict[int, dict]:
    errors = {code: error for code, error in ERRORS.items() if include_pdf or code not in PDF_ERRORS}
    return {
        status: {
            "model": AIErrorResponse,
            "description": ", ".join(code for code, (value, _) in errors.items() if value == status),
            "content": {"application/json": {"examples": {
                code: {"value": {"detail": detail, "code": code}}
                for code, (value, detail) in errors.items() if value == status
            }}},
        }
        for status in statuses
    }


AI_RESPONSES = error_responses(429, 502, 503, 504)
AI_RESPONSES[429]["headers"] = {
    "Retry-After": {"description": "Seconds until another request can be admitted", "schema": {"type": "integer"}},
}


@router.post(
    "/extract",
    response_model=ExtractionResponse,
    summary="Extract reviewable task drafts from text",
    description=(
        "Requires a valid bearer session. Accepts 1–10,000 characters of nonblank text "
        "and an IANA timezone. Returns at most five editable drafts, each with optional "
        "suggested subtasks and helpful-resource links; never saves tasks, subtasks or links. "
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


IMAGE_SUCCESS_EXAMPLE = {
    "drafts": [{
        "title": "Submit network assignment",
        "description": "Include the required diagrams.",
        "due_date": "2026-12-10",
        "warnings": [],
        "subtasks": [
            {"title": "Finish the network diagrams", "estimated_minutes": 40},
            {"title": "Proofread the final answer", "estimated_minutes": 15},
        ],
        "resources": [{
            "title": "Computer networking learning resources",
            "url": "https://www.cloudflare.com/learning/network-layer/what-is-a-computer-network/",
            "reason": "Clear background material for common networking concepts.",
        }],
    }],
    "warnings": [],
}


@file_router.post(
    "/extract-file",
    response_model=ExtractionResponse,
    summary="Extract reviewable task drafts from an image or PDF",
    description=(
        "Requires a valid bearer session and a multipart form containing one single-frame "
        "JPEG or PNG or one unencrypted text-layer PDF, plus one IANA timezone. "
        f"Maximum file size is {MAX_UPLOAD_BYTES:,} bytes (5 MB). "
        f"Images may have up to {MAX_IMAGE_PIXELS:,} decoded pixels (16 megapixels). "
        f"PDFs may have up to {MAX_PDF_PAGES} pages and {MAX_SOURCE_CHARACTERS:,} extracted characters. "
        "Scanned PDFs without a readable text layer require pasted text. "
        "Returns up to five editable drafts, each with optional suggested subtasks and "
        "helpful-resource links, or an empty list. Relative deadlines use "
        "the server date in the supplied timezone. Uploads, source text, drafts and link "
        "suggestions are transient. Explicit user confirmation is required before a "
        "separate task save."
    ),
    openapi_extra={
        # Declaring File/Form parameters would make FastAPI parse before auth.
        "requestBody": {
            "required": True,
            "content": {"multipart/form-data": {
                "schema": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["file", "timezone"],
                    "properties": {
                        "file": {
                            "type": "string", "format": "binary",
                            "description": "Single-frame JPEG or PNG or unencrypted text-layer PDF",
                        },
                        "timezone": TIMEZONE_ADAPTER.json_schema(),
                    },
                },
            }},
        },
    },
    responses={
        200: {"content": {"application/json": {"examples": {
            "drafts": {"value": IMAGE_SUCCESS_EXAMPLE},
            "no_action": {"value": {"drafts": [], "warnings": []}},
        }}}},
        **AI_RESPONSES,
        **error_responses(401, 413, 415, 422, 503, 504, include_pdf=True),
    },
)
async def extract_file(
    request: Request,
    current_user: UserPublic = Depends(get_current_user),
    service: ExtractionService = Depends(get_extraction_service),
    limiter: UsageLimiter = Depends(get_usage_limiter),
) -> ExtractionResponse:
    limiter.acquire(current_user.id)
    source, timezone = await read_capture_upload(request)
    if isinstance(source, str):
        return await service.extract(ExtractRequest(text=source, timezone=timezone))
    return await service.extract_image(source, timezone)


router.include_router(file_router)
