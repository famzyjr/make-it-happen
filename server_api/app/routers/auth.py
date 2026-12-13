"""Registration, login, session, and logout endpoints."""

from collections.abc import Mapping
from datetime import timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from fastapi.security import HTTPAuthorizationCredentials
from psycopg import Connection
from pydantic import BaseModel

from ..auth_rate_limit import (
    AuthRateLimitExceeded,
    AuthRateLimitUnavailable,
    admit_auth_attempt,
)
from ..config import settings
from ..database import get_db
from ..dependencies import bearer_scheme, get_current_user, invalid_session
from ..schemas import AuthResponse, LoginRequest, RegisterRequest, UserPublic
from ..security import (
    create_session_token,
    hash_password,
    hash_session_token,
    to_iso,
    utcnow,
    verify_password,
)

class AuthError(BaseModel):
    detail: str


class AuthValidationDetail(BaseModel):
    loc: list[str | int]
    msg: str
    type: str


class AuthValidationError(BaseModel):
    detail: list[AuthValidationDetail]


class AuthRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            try:
                return await handler(request)
            except RequestValidationError as exc:
                # Only include known locations and messages that cannot contain input.
                return JSONResponse(
                    status_code=422,
                    content={"detail": [
                        {
                            "loc": [
                                part for part in error["loc"]
                                if isinstance(part, int)
                                or part in {"body", "name", "email", "password"}
                            ],
                            "msg": (
                                error["msg"] if error["type"] in {
                                    "missing", "string_type", "string_too_short",
                                    "string_too_long", "email_format", "nul_character",
                                    "password_uppercase", "password_digit",
                                } else "Invalid authentication request body."
                            ),
                            "type": error["type"],
                        }
                        for error in exc.errors()
                    ]},
                )

        return handle


router = APIRouter(prefix="/auth", tags=["auth"], route_class=AuthRoute)
INVALID_BODY = {422: {"model": AuthValidationError, "description": "Invalid request with redacted field errors"}}
INVALID_SESSION = {401: {"model": AuthError, "description": "Missing, invalid, expired or revoked session"}}
AUTH_RATE_LIMIT_RESPONSES = {
    429: {
        "model": AuthError,
        "description": "Authentication attempt limit reached",
        "headers": {
            "Retry-After": {
                "description": "Seconds until the applicable fixed window resets",
                "schema": {"type": "integer", "minimum": 1},
            }
        },
    },
    503: {"model": AuthError, "description": "Authentication admission is temporarily unavailable"},
}
# Complete the existing commit/rollback lifecycle before sending an auth write response.
WriteDB = Annotated[Connection, Depends(get_db, scope="function")]
# Use the same password verification work when the account lookup misses.
UNKNOWN_ACCOUNT_PASSWORD_HASH = hash_password("")


def _admit_auth_attempt(operation: str, email: str, request: Request) -> None:
    try:
        admit_auth_attempt(operation, email, request)
    except AuthRateLimitExceeded as error:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please try again later.",
            headers={"Retry-After": str(error.retry_after)},
        ) from None
    except AuthRateLimitUnavailable:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is temporarily unavailable. Please try again later.",
        ) from None


def _create_session(db: Connection, user_id: int) -> str:
    token, token_hash = create_session_token()
    now = utcnow()
    expires_at = now + timedelta(days=settings.session_expire_days)

    db.execute(
        """
        INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
        VALUES (%s, %s, %s, %s)
        """,
        (token_hash, user_id, to_iso(now), to_iso(expires_at)),
    )
    return token


def _to_user(row: Mapping[str, Any]) -> UserPublic:
    return UserPublic(
        id=row["id"],
        name=row["name"],
        email=row["email"],
        created_at=row["created_at"],
    )


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        409: {"model": AuthError, "description": "Email already registered"},
        **INVALID_BODY,
        **AUTH_RATE_LIMIT_RESPONSES,
    },
)
def register(
    payload: RegisterRequest,
    request: Request,
    db: WriteDB,
) -> AuthResponse:
    _admit_auth_attempt("register", payload.email, request)
    user_row = db.execute(
        """
        INSERT INTO users (name, email, password_hash, created_at)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (email) DO NOTHING
        RETURNING id, name, email, created_at
        """,
        (
            payload.name,
            payload.email,
            hash_password(payload.password),
            to_iso(utcnow()),
        ),
    ).fetchone()

    if user_row is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    token = _create_session(db, user_row["id"])

    return AuthResponse(
        access_token=token,
        user=_to_user(user_row),
    )


@router.post(
    "/login",
    response_model=AuthResponse,
    responses={
        401: {"model": AuthError, "description": "Invalid email or password"},
        **INVALID_BODY,
        **AUTH_RATE_LIMIT_RESPONSES,
    },
)
def login(
    payload: LoginRequest,
    request: Request,
    db: WriteDB,
) -> AuthResponse:
    _admit_auth_attempt("login", payload.email, request)
    user_row = db.execute(
        """
        SELECT id, name, email, password_hash, created_at
        FROM users
        WHERE email = %s
        """,
        (payload.email,),
    ).fetchone()

    stored_hash = (
        user_row["password_hash"] if user_row is not None else UNKNOWN_ACCOUNT_PASSWORD_HASH
    )
    password_matches = verify_password(payload.password, stored_hash)
    if user_row is None or not password_matches:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = _create_session(db, user_row["id"])

    return AuthResponse(
        access_token=token,
        user=_to_user(user_row),
    )


@router.get("/me", response_model=UserPublic, responses=INVALID_SESSION)
def me(current_user: UserPublic = Depends(get_current_user)) -> UserPublic:
    return current_user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, responses=INVALID_SESSION)
def logout(
    db: WriteDB,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    _: UserPublic = Depends(get_current_user),
) -> Response:
    if credentials is None:
        raise invalid_session()

    revoked = db.execute(
        "DELETE FROM sessions WHERE token_hash = %s",
        (hash_session_token(credentials.credentials),),
    )
    if revoked.rowcount == 0:
        raise invalid_session()

    return Response(status_code=status.HTTP_204_NO_CONTENT)
