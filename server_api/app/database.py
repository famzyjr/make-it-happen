
"""SQLite connection helpers and schema initialization."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager

from .config import settings


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id
    ON sessions (user_id);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
    ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users (id),
    title TEXT NOT NULL CHECK (
        length(title) BETWEEN 2 AND 100
        AND title = trim(title)
    ),
    description TEXT NOT NULL DEFAULT ''
        CHECK (length(description) <= 500),
    category TEXT NOT NULL DEFAULT 'personal'
        CHECK (
            category IN (
                'personal',
                'education',
                'work',
                'project',
                'other'
            )
        ),
    priority TEXT NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high')),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending',
                'in_progress',
                'completed'
            )
        ),
    due_date TEXT,
    estimated_minutes INTEGER CHECK (
        estimated_minutes IS NULL OR
        (
            typeof(estimated_minutes) = 'integer'
            AND estimated_minutes BETWEEN 1 AND 1440
        )
    ),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_created_id
    ON tasks (user_id, created_at, id);

CREATE TABLE IF NOT EXISTS subtasks (
    id TEXT PRIMARY KEY NOT NULL,
    task_id TEXT NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (
        length(title) BETWEEN 2 AND 100
        AND title = trim(title)
    ),
    estimated_minutes INTEGER CHECK (
        estimated_minutes IS NULL OR
        (
            typeof(estimated_minutes) = 'integer'
            AND estimated_minutes BETWEEN 1 AND 1440
        )
    ),
    position INTEGER NOT NULL CHECK (
        typeof(position) = 'integer'
    ),
    completed_at TEXT,
    UNIQUE (task_id, position)
);

CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (
        length(title) BETWEEN 2 AND 100
        AND title = trim(title)
    ),
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Personal',
    source TEXT NOT NULL DEFAULT 'Manual',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_schedules_user_date
    ON schedules (user_id, date, start_time);
"""


def connect() -> sqlite3.Connection:
    """Open a new SQLite connection with sane defaults."""

    settings.database_file.parent.mkdir(parents=True, exist_ok=True)

    connection = sqlite3.connect(
        settings.database_file,
        timeout=10,
        check_same_thread=False,
    )

    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA journal_mode = WAL")
    connection.execute("PRAGMA busy_timeout = 5000")

    return connection


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    """Provide a transactional connection for scripts and startup tasks."""

    connection = connect()

    try:
        yield connection
        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()


def get_db() -> Iterator[sqlite3.Connection]:
    """FastAPI dependency that yields a transactional connection."""

    with db_session() as connection:
        yield connection


def init_db() -> None:
    """Create the tables needed by the application."""

    with db_session() as connection:
        connection.executescript(SCHEMA)
