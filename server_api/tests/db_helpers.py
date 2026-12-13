"""Shared PostgreSQL helpers for persistence-boundary tests."""

from psycopg import sql
from psycopg.pq import TransactionStatus

from app import database


def snapshot_database() -> dict[str, list[tuple]]:
    """Return every user table's contents in deterministic order."""
    with database.db_session() as db:
        tables = [
            row["tablename"]
            for row in db.execute(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
            )
        ]
        return {
            table: [
                tuple(row.values())
                for row in db.execute(sql.SQL("SELECT * FROM {} ORDER BY 1").format(sql.Identifier("public", table)))
            ]
            for table in tables
        }


def make_read_only(connection):
    """Make every subsequent transaction on this connection read-only."""
    connection.autocommit = True
    connection.execute("SET default_transaction_read_only = on")
    connection.autocommit = False
    return connection


def is_idle(connection) -> bool:
    return connection.info.transaction_status == TransactionStatus.IDLE
