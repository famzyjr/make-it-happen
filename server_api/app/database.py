
"""PostgreSQL connection helpers and transactional retention cleanup."""

from collections.abc import Iterator
from contextlib import contextmanager

import psycopg
from psycopg import Connection
from psycopg.rows import dict_row

from .config import settings
from .security import to_iso, utcnow

SESSION_CLEANUP_BATCH_SIZE = 500
AUTH_LIMIT_CLEANUP_BATCH_SIZE = 500


# Used by the task and other persistence modules.
DatabaseError = psycopg.Error


def connect() -> Connection:
    """Open a PostgreSQL connection with dictionary rows."""

    return psycopg.connect(
        settings.database_url,
        row_factory=dict_row,
    )


@contextmanager
def db_session() -> Iterator[Connection]:
    """Provide a transactional PostgreSQL connection."""

    connection = connect()

    try:
        yield connection
        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()


def get_db() -> Iterator[Connection]:
    """FastAPI dependency that yields a transactional connection."""

    with db_session() as connection:
        yield connection


def cleanup_expired_rows(now=None) -> tuple[int, int]:
    """Delete at most one indexed batch of expired sessions and auth counters."""

    session_cutoff = to_iso(now or utcnow())
    with db_session() as connection:
        expired_sessions = connection.execute(
            """
            WITH expired AS (
                SELECT ctid
                FROM sessions
                WHERE expires_at <= %s
                ORDER BY expires_at, token_hash
                LIMIT %s
                FOR UPDATE SKIP LOCKED
            )
            DELETE FROM sessions AS session
            USING expired
            WHERE session.ctid = expired.ctid
            """,
            (session_cutoff, SESSION_CLEANUP_BATCH_SIZE),
        ).rowcount
        expired_limits = connection.execute(
            """
            WITH expired AS (
                SELECT ctid
                FROM auth_rate_limits
                WHERE expires_at <= statement_timestamp()
                ORDER BY expires_at, scope, key_digest
                LIMIT %s
                FOR UPDATE SKIP LOCKED
            ), deleted AS (
                DELETE FROM auth_rate_limits AS rate_limit
                USING expired
                WHERE rate_limit.ctid = expired.ctid
                RETURNING 1
            ), adjusted AS (
                UPDATE auth_rate_limit_capacity
                SET active_rows = GREATEST(
                    0, active_rows - (SELECT count(*) FROM deleted)
                )
                WHERE id = 1
                RETURNING active_rows
            )
            SELECT count(*) AS deleted_count FROM deleted
            """,
            (AUTH_LIMIT_CLEANUP_BATCH_SIZE,),
        ).fetchone()["deleted_count"]
    return expired_sessions, expired_limits
