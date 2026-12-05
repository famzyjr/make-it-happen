"""Shared FastAPI dependencies."""

import sqlite3

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .database import get_db
from .schemas import UserPublic
from .security import hash_session_token, parse_iso, utcnow

bearer_scheme = HTTPBearer(auto_error=False)


def _unauthorized(detail: str = "Invalid or expired session") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: sqlite3.Connection = Depends(get_db),
) -> UserPublic:
    """Resolve the bearer token to an active user session."""

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _unauthorized()

    token_hash = hash_session_token(credentials.credentials)
    row = db.execute(
        """
        SELECT u.id, u.name, u.email, u.created_at, s.expires_at
        FROM sessions AS s
        JOIN users AS u ON u.id = s.user_id
        WHERE s.token_hash = ?
        """,
        (token_hash,),
    ).fetchone()

    if row is None:
        raise _unauthorized()

    if parse_iso(row["expires_at"]) <= utcnow():
        db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
        raise _unauthorized()

    return UserPublic(
        id=row["id"],
        name=row["name"],
        email=row["email"],
        created_at=row["created_at"],
    )
