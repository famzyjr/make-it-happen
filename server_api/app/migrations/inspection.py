"""Compare managed public relations against frozen PostgreSQL catalog definitions."""

import copy
import json
from pathlib import Path

AUTH = ("users", "sessions")
FOUR = (*AUTH, "tasks", "subtasks")
BUSINESS = (*FOUR, "schedules")
CURRENT_V2 = "current-v2"
CURRENT = "current-v3"
CURRENT_TABLES = (*BUSINESS, "auth_rate_limits", "auth_rate_limit_capacity")
LEDGER = "schema_migrations"
MANAGED = (*CURRENT_TABLES, LEDGER)


class MigrationError(Exception):
    """Only fixed diagnostics may cross the CLI or startup boundary."""


# Ignore physical OIDs, grants and storage parameters. Include every user column,
# constraint, index and trigger on managed relations, including invalid indexes.
CATALOG = """
SELECT c.relname AS name, jsonb_build_object(
    'relation', jsonb_build_array(c.relkind,c.relpersistence,c.relrowsecurity,
        c.relforcerowsecurity,c.relhasrules,c.relispartition,
        EXISTS(SELECT 1 FROM pg_inherits WHERE c.oid IN (inhrelid,inhparent))),
    'columns', (SELECT jsonb_agg(concat_ws(' ',a.attname,format_type(a.atttypid,a.atttypmod),
        CASE WHEN a.attnotnull THEN 'required' ELSE 'nullable' END,
        nullif(a.attidentity,''),nullif(a.attgenerated,''),
        CASE WHEN a.attcollation <> t.typcollation THEN 'custom-collation' END,
        pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum)
        FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
        LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
    'constraints', (SELECT jsonb_object_agg(conname,pg_get_constraintdef(oid))
        FROM pg_constraint WHERE conrelid=c.oid AND contype <> 'n'),
    'indexes', (SELECT jsonb_object_agg(i.relname,pg_get_indexdef(i.oid))
        FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid WHERE indrelid=c.oid),
    'unsafe', EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=c.oid
                       AND (NOT tgisinternal OR tgenabled <> 'O'))
        OR EXISTS(SELECT 1 FROM pg_index WHERE indrelid=c.oid
                   AND NOT (indisvalid AND indisready AND indislive))
        OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=c.oid AND NOT convalidated)
) AS shape FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname=ANY(%s)
"""


def catalog(db):
    return {row["name"]: row["shape"] for row in db.execute(CATALOG, (list(MANAGED),))}


EXPECTED = json.loads(Path(__file__).with_name("catalog.json").read_text())
V2_EXPECTED = copy.deepcopy(EXPECTED)
V2_EXPECTED["tasks"]["constraints"].pop("tasks_user_id_id_key")
V2_EXPECTED["tasks"]["indexes"].pop("tasks_user_id_id_key")
V2_EXPECTED["schedules"]["columns"].remove("task_id text nullable")
V2_EXPECTED["schedules"]["constraints"].pop("schedules_user_task_fkey")
V2_EXPECTED["schedules"]["indexes"].pop("idx_schedules_user_task_id")


def classify(db):
    """Return the exact managed layout, identity repair and legacy FK/check flags."""
    if db.execute("""
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE c.relname=ANY(%s) AND n.nspname <> 'public'
          AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_' LIMIT 1
    """, (list(MANAGED),)).fetchone():
        raise MigrationError("Ambiguous application schema.")
    actual = catalog(db)
    # pg_restore reparses BETWEEN as two comparisons and flattens their AND.
    # Accept only the exact equivalent three-predicate forms observed on restore.
    for table in ("tasks", "subtasks", "schedules"):
        checks = actual.get(table, {}).get("constraints") or {}
        key = table + "_title_check"
        for trim in ("TRIM(BOTH FROM title)", "btrim(title)"):
            flat = f"CHECK (((length(title) >= 2) AND (length(title) <= 100) AND (title = {trim})))"
            if checks.get(key) == flat:
                checks[key] = EXPECTED[table]["constraints"][key].replace("TRIM(BOTH FROM title)", trim)
    tracked = LEDGER in actual
    tables = actual.keys() - {LEDGER}
    if not tables and not tracked:
        if db.execute("SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace").fetchone():
            raise MigrationError("Unrecognized nonempty public schema.")
        return (), False, False
    if tables == set(CURRENT_TABLES):
        layout = (
            CURRENT
            if "task_id text nullable" in (actual["schedules"]["columns"] or [])
            else CURRENT_V2
        )
    else:
        allowed = (BUSINESS,) if tracked else (AUTH, FOUR, BUSINESS)
        layout = next((group for group in allowed if tables == set(group)), None)
    if not layout:
        raise MigrationError("Unsupported table combination.")
    if tracked and layout not in (BUSINESS, CURRENT_V2, CURRENT):
        raise MigrationError("Unsupported tracked schema.")

    # Normalize only the two independently documented historical differences.
    missing_identity = False
    legacy = False
    if not tracked:
        columns = actual["users"]["columns"] or []
        if columns and columns[0] == "id bigint required":
            missing_identity = True
            columns[0] = EXPECTED["users"]["columns"][0]
        if "tasks" in tables:
            fk = actual["tasks"]["constraints"] or {}
            checks = actual["subtasks"]["constraints"] or {}
            if (fk.get("tasks_user_id_fkey") == "FOREIGN KEY (user_id) REFERENCES users(id)"
                    and checks.get("subtasks_position_check") == 'CHECK (("position" >= 0))'):
                legacy = True
                for table in ("tasks", "subtasks"):
                    key = table + "_title_check"
                    original = EXPECTED[table]["constraints"][key]
                    if actual[table]["constraints"].get(key) != original.replace(
                        "TRIM(BOTH FROM title)", "btrim(title)"
                    ):
                        raise MigrationError("Unknown historical title constraint.")
                    actual[table]["constraints"][key] = original
                fk["tasks_user_id_fkey"] = EXPECTED["tasks"]["constraints"]["tasks_user_id_fkey"]
                del checks["subtasks_position_check"]
            elif tables == set(FOUR):
                raise MigrationError("Unrecognized four-table schema.")
    expected_shapes = EXPECTED if layout == CURRENT else V2_EXPECTED
    for name, shape in actual.items():
        if shape != expected_shapes[name]:
            raise MigrationError(f"Schema drift in {name}.")
    if layout in (CURRENT_V2, CURRENT) and not db.execute("""
        SELECT 1 FROM public.auth_rate_limit_capacity
        WHERE id=1 AND active_rows=(SELECT count(*) FROM public.auth_rate_limits)
    """).fetchone():
        # Expired rows still count until cleanup deletes them in the same transaction.
        raise MigrationError("Rate limit capacity mismatch.")
    return layout, missing_identity, legacy


def identity_restart(db, missing):
    maximum = db.execute("SELECT max(id) AS id FROM public.users").fetchone()["id"]
    if maximum is not None and maximum >= 2**63 - 1:
        raise MigrationError("User identity range exhausted.")
    if missing:
        if db.execute("SELECT to_regclass('public.users_id_seq') AS seq").fetchone()["seq"]:
            raise MigrationError("Conflicting user identity sequence.")
        return max(1, (maximum or 0) + 1)
    if not db.execute("""
        SELECT 1 FROM pg_sequence WHERE seqrelid=to_regclass('public.users_id_seq')
          AND seqrelid=pg_get_serial_sequence('public.users','id')::regclass
          AND seqtypid='bigint'::regtype AND seqincrement=1 AND seqmin=1
          AND seqmax=9223372036854775807 AND NOT seqcycle AND seqcache=1 AND seqstart=1
    """).fetchone():
        raise MigrationError("Unexpected identity sequence.")
    row = db.execute("SELECT last_value, is_called FROM public.users_id_seq").fetchone()
    following = row["last_value"] + int(row["is_called"])
    if following >= 2**63:
        raise MigrationError("User identity range exhausted.")
    return maximum + 1 if maximum is not None and following <= maximum else None
