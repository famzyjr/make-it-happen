
"""Linear, immutable SQL migrations. Each command owns a fresh connection."""

from hashlib import sha256
from pathlib import Path
import traceback

from psycopg.errors import LockNotAvailable, QueryCanceled
from psycopg.rows import dict_row

from .adoption import reconcile
from .inspection import (
    BUSINESS,
    CURRENT,
    CURRENT_TABLES,
    CURRENT_V2,
    MigrationError,
    classify,
    identity_restart,
)

DIRECTORY = Path(__file__).with_name("sql")

MANIFEST = (
    ("0001_business_schema", "2d61b92d74b02ee2472072d25c91a86f23cededa9a634c42217451cc21245ff5"),
    ("0002_auth_rate_limits", "a2e208750e84dfafe62e62777b6bcdffa856ed1dbd8cb7087171e569ed212975"),
    ("0003_schedule_task_links", "8d138b7ea8dac0b0682b1a614f4c4e7abcb31e35918518012c9d2a4afa4b78a1"),
)

CREATE_LEDGER = """
CREATE TABLE public.schema_migrations (
    version integer PRIMARY KEY CHECK (version > 0),
    name text NOT NULL UNIQUE,
    checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
    applied_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    method text NOT NULL CHECK (method IN ('executed','adopted'))
);
"""


def scripts():
    if sorted(p.stem for p in DIRECTORY.glob("*.sql")) != [
        name for name, _ in MANIFEST
    ]:
        raise MigrationError("Migration file set mismatch.")

    result = []

    for name, digest in MANIFEST:
        content = (DIRECTORY / (name + ".sql")).read_bytes()

        if sha256(content).hexdigest() != digest:
            raise MigrationError("Migration checksum mismatch.")

        result.append(content.decode())

    return result


def history(db, layout):
    if not db.execute(
        "SELECT to_regclass('public.schema_migrations') AS ledger"
    ).fetchone()["ledger"]:
        return 0

    rows = db.execute(
        "SELECT version,name,checksum "
        "FROM public.schema_migrations ORDER BY version"
    ).fetchall()

    expected = {
        BUSINESS: 1,
        CURRENT_V2: 2,
        CURRENT: 3,
    }.get(layout)

    if expected is None or len(rows) != expected or any(
        (row["version"], row["name"], row["checksum"])
        != (i, *MANIFEST[i - 1])
        for i, row in enumerate(rows, 1)
    ):
        raise MigrationError("Migration history mismatch.")

    return expected


def _command(db, command):
    if command != "upgrade":
        db.execute(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"
        )
    else:
        db.execute(
            "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
        )

    db.execute("SET LOCAL lock_timeout = '5s'")
    db.execute("SET LOCAL statement_timeout = '30s'")

    # Application queries use unqualified names. Never verify a different
    # namespace from the one those queries will actually resolve.
    if not db.execute("""
        SELECT pg_catalog.current_schemas(false) = ARRAY['public']::name[] AS safe
    """).fetchone()["safe"]:
        raise MigrationError(
            "Expected public as the sole application schema."
        )

    db.execute("SET LOCAL search_path = public")

    if command == "upgrade":
        db.execute(
            "SELECT pg_advisory_xact_lock(1835627057, 1)"
        )

    files = scripts()
    layout, missing, legacy = classify(db)
    version = history(db, layout)
    restart = identity_restart(db, missing) if layout else None

    current = version == len(files) and restart is None

    if command == "status":
        table_count = (
            len(layout)
            if isinstance(layout, tuple)
            else len(CURRENT_TABLES)
        )

        return (
            f"version={version} tables={table_count} "
            f"legacy_constraints={legacy} "
            f"identity_repair={restart is not None} "
            f"current={current}"
        )

    if command == "check" and not current:
        raise MigrationError(
            "Database requires an explicit upgrade."
        )

    if current:
        return "Schema verified at version 3."

    if layout:
        db.execute(
            "LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE"
        )

        restart = identity_restart(db, missing)

        reconcile(
            db,
            layout,
            missing,
            legacy,
            restart,
            files[0],
        )

    if not version:
        db.execute(CREATE_LEDGER)

    for number, script in enumerate(files, 1):
        if number <= version:
            continue

        adopted = (
            bool(layout)
            if number == 1
            else layout in (CURRENT_V2, CURRENT)
            if number == 2
            else layout == CURRENT
        )

        if not adopted:
            db.execute(script)

        db.execute("""
            INSERT INTO public.schema_migrations
                (version, name, checksum, method)
            VALUES (%s, %s, %s, %s)
        """, (
            number,
            *MANIFEST[number - 1],
            "adopted" if adopted else "executed",
        ))

    final_layout = classify(db)[0]

    if (
        history(db, final_layout) != len(files)
        or final_layout != CURRENT
        or identity_restart(db, False) is not None
    ):
        raise MigrationError(
            "Final schema verification failed."
        )

    return "Schema upgraded to version 3."


def run(connect, command="check"):
    if command not in ("check", "status", "upgrade"):
        raise MigrationError("Unknown migration command.")

    try:
        with connect() as db:
            db.row_factory = dict_row

            with db.transaction():
                return _command(db, command)

    except LockNotAvailable:
        raise MigrationError("Database lock timeout.") from None

    except QueryCanceled:
        raise MigrationError(
            "Database statement canceled or timed out."
        ) from None

    except MigrationError:
        raise

    except Exception as error:
        # Temporary local diagnostics.
        # Show PostgreSQL error details without printing SQL parameters.
        print(
            f"\nMigration diagnostic: {type(error).__name__}",
            flush=True,
        )

        print(
            f"SQLSTATE: {getattr(error, 'sqlstate', None)}",
            flush=True,
        )

        diagnostic = getattr(error, "diag", None)

        if diagnostic:
            for label, attribute in (
                ("Primary error", "message_primary"),
                ("Detail", "message_detail"),
                ("Hint", "message_hint"),
                ("Statement position", "statement_position"),
            ):
                value = getattr(diagnostic, attribute, None)

                if value:
                    print(f"{label}: {value}", flush=True)

        print("Traceback locations:", flush=True)

        for frame in traceback.extract_tb(error.__traceback__):
            print(
                f"  {frame.filename}:{frame.lineno} in {frame.name}",
                flush=True,
            )

        raise MigrationError(
            "Database migration or verification failed."
        ) from None
