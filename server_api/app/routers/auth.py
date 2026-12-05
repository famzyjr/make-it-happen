"""Registration, login, session, and logout endpoints."""

import sqlite3
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.security import HTTPAuthorizationCredentials

from ..config import settings
from ..database import get_db
from ..dependencies import bearer_scheme, get_current_user
from ..schemas import AuthResponse, LoginRequest, RegisterRequest, UserPublic
from ..security import (
    create_session_token,
    hash_password,
    hash_session_token,
    to_iso,
    utcnow,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def _create_session(db: sqlite3.Connection, user_id: int) -> str:
    token, token_hash = create_session_token()
    now = utcnow()
    expires_at = now + timedelta(days=settings.session_expire_days)

    db.execute(
        """
        INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
        VALUES (?, ?, ?, ?)
        """,
        (token_hash, user_id, to_iso(now), to_iso(expires_at)),
    )
    return token


def _to_user(row: sqlite3.Row) -> UserPublic:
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
)
def register(
    payload: RegisterRequest,
    db: sqlite3.Connection = Depends(get_db),
) -> AuthResponse:
    existing_user = db.execute(
        "SELECT id FROM users WHERE email = ?",
        (payload.email,),
    ).fetchone()

    if existing_user is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    cursor = db.execute(
        """
        INSERT INTO users (name, email, password_hash, created_at)
        VALUES (?, ?, ?, ?)
        """,
        (
            payload.name,
            payload.email,
            hash_password(payload.password),
            to_iso(utcnow()),
        ),
    )

    user_row = db.execute(
        "SELECT id, name, email, created_at FROM users WHERE id = ?",
        (cursor.lastrowid,),
    ).fetchone()
    token = _create_session(db, user_row["id"])

    return AuthResponse(
        access_token=token,
        user=_to_user(user_row),
    )


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    db: sqlite3.Connection = Depends(get_db),
) -> AuthResponse:
    user_row = db.execute(
        """
        SELECT id, name, email, password_hash, created_at
        FROM users
        WHERE email = ?
        """,
        (payload.email,),
    ).fetchone()

    if user_row is None or not verify_password(
        payload.password,
        user_row["password_hash"],
    ):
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


@router.get("/me", response_model=UserPublic)
def me(current_user: UserPublic = Depends(get_current_user)) -> UserPublic:
    return current_user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    _: UserPublic = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> Response:
    if credentials is not None:
        db.execute(
            "DELETE FROM sessions WHERE token_hash = ?",
            (hash_session_token(credentials.credentials),),
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)
