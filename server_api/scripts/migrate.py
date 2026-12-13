"""Run with python -m scripts.migrate status|check|upgrade."""

import os
import sys

import psycopg
from psycopg.conninfo import conninfo_to_dict

from app.migrations import MigrationError, run


def main():
    if sys.argv[1:] not in (["status"], ["check"], ["upgrade"]):
        print(__doc__, file=sys.stderr)
        return 2
    try:
        url = os.environ.get("MIGRATION_DATABASE_URL", "")
        if not url.startswith(("postgresql://", "postgres://")) or any(
            key.startswith("PG") for key in os.environ
        ):
            raise ValueError
        options = conninfo_to_dict(url)
        if not all(options.get(k) for k in ("host", "dbname", "user")) or "service" in options:
            raise ValueError
        print(run(lambda: psycopg.connect(url, connect_timeout=5), sys.argv[1]))
        return 0
    except MigrationError as error:
        print(str(error), file=sys.stderr)
    except Exception:
        print("Set an explicit MIGRATION_DATABASE_URL and unset PG overrides.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
