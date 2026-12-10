"""Shared FastAPI dependencies."""

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg import Connection

from .database import get_db
from .schemas import UserPublic
from .security import hash_session_token, parse_iso, utcnow

bearer_scheme = HTTPBearer(auto_error=False)


def invalid_session() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired session",
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Connection = Depends(get_db),
) -> UserPublic:
    """Resolve the bearer token to an active user session."""

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise invalid_session()

    token_hash = hash_session_token(credentials.credentials)
    row = db.execute(
        """
        SELECT u.id, u.name, u.email, u.created_at, s.expires_at
        FROM sessions AS s
        JOIN users AS u ON u.id = s.user_id
        WHERE s.token_hash = %s
        """,
        (token_hash,),
    ).fetchone()

    if row is None or parse_iso(row["expires_at"]) <= utcnow():
        raise invalid_session()

    # End the read transaction before the route performs external or long-running
    # work. The row values above are already materialized.
    db.commit()

    return UserPublic(
        id=row["id"],
        name=row["name"],
        email=row["email"],
        created_at=row["created_at"],
    )
