# PostgreSQL migration and recovery runbook

Run from `server_api` with the release's Python environment. Run verification
only through the private PostgreSQL infrastructure described below.

## Target and privileges

The CLI reads only the explicit process variable `MIGRATION_DATABASE_URL`
for the target. Supply a PostgreSQL URI with user, host and database through
a protected secret channel. Unset libpq PG environment overrides. The CLI
does not load application settings, dotenv files or the API's default URL.
Do not put credentials on command lines or in logs.

Use a dedicated database and trusted `public` schema. Restrict CREATE to trusted
owners. Confirm that the role's effective non-system search path is public alone.
Managed names in other application schemas cause refusal. Use a direct connection to the intended
primary. Verify server, database, role, schema ownership and search path
independently before approval. The CLI cannot establish business ownership.

- The migration role needs CONNECT, USAGE and CREATE on public, ownership
  of managed objects or equivalent ALTER rights, sequence access, and rights
  to lock, read and validate existing relations and write migration records.
  No superuser or database creation privileges are needed.
- The web role needs CONNECT, schema USAGE, application table DML, SELECT on
  the ledger and SELECT and USAGE on users_id_seq. Grant these after migration
  and before starting the API. Keep DDL and ledger writes with the owner.
  Check actual provider grants before release. The Blueprint's linked
  DATABASE_URL alone does not provision separate roles.
- Configure the web role's DATABASE_URL separately. Keep the Phase 1.3 HMAC
  key stable across the release and preserve trusted proxy and CORS settings.
  Do not inject migration credentials into the web process.

## Authorized release

1. Before a production change, obtain separate inventory authorization.
   Record the current application revision, PostgreSQL major version, owners,
   table and sequence definitions, constraints, indexes, triggers, grants,
   active writers and existing migration history. Compare with prior release
   records. A missing entire ledger cannot be distinguished from a genuinely
   unversioned database using the remaining tables alone. Investigate any
   unexpected absence. Preserve an access-controlled schema-only dump.
2. Run `python -m scripts.migrate status`. This read-only command reports the
   tracked version (zero if unversioned), table count, legacy constraints,
   identity repair and currency. Drift returns a nonzero exit. Stop on any
   unexpected result. Do not edit the ledger, force-stamp or recreate tables.
3. Before authorizing upgrade, stop all writers including background cleanup,
   old API replicas, imports, direct sequence consumers and administrative DDL.
   Take a consistent encrypted backup with a matching PostgreSQL toolchain,
   including sequences and the ledger. Preserve roles and grants separately.
   Record backup checksum, recovery point and restore owner. Restore to an
   isolated empty database first. Rehearse upgrade and compare the data there.
   Keep the original database and backup intact until recovery is verified.
4. Obtain explicit approval for this target, backup, maintenance window and
   release revision. Recheck status under the freeze. Run once as owner.

   ```sh
   python -m scripts.migrate upgrade && python -m scripts.migrate check
   ```

   Stop on any failure. Check is read-only and requires the latest version.
   The release command is separate from build and web startup. Never add
   upgrade to a restart hook.
5. Compare pre/post counts and ordered per-owner digests of every business
   row, including IDs, password hashes, session digests and expiries, task
   status, child ordering and completion, and raw calendar dates and times.
   Check limiter digest/window/attempt values and the singleton count of all
   persisted buckets, including expired ones awaiting deletion. Check the
   next identity exceeds every stored ID without consuming it. Keep sensitive
   values out of logs. Complete parity checks before enabling retention.
6. Verify runtime grants and run the read-only check using runtime credentials
   in the release environment. Start the web service with the Blueprint command.

   ```sh
   uvicorn app.main:app --lifespan on --log-config uvicorn-logging.yaml --host 0.0.0.0 --port $PORT --no-proxy-headers
   ```

   Startup checks the schema before retention or requests. Successful startup
   resumes normal bounded expiration. Verify health and approved synthetic
   application checks before reopening writes.

## Supported layouts and execution

- Empty public schema runs 0001 (business) and 0002 (limiter).
- The frozen auth-only layout gains identity generation if missing. The
  four-table caee1ad layout gains cascading task ownership, canonical trimmed
  title checks and removal of its extra nonnegative position check. Missing
  business tables are created from the pinned baseline. No rows are rewritten.
- The five-table 58652d2 and seven-table cab43cc shapes are adopted after
  verification. Supported mixtures retain the known auth identity omission
  or the complete early task/subtask constraint set after later additive
  initialization. A tracked v1 database must match the canonical business
  schema. Existing limiter tables must be a complete, consistent pair.
- Unrelated tables alongside a recognized layout are ignored. A public
  schema containing only unknown relations is refused. No SQLite conversion.
  The catalog snapshot was captured on PostgreSQL 14. Rehearse on the target
  major version. Equivalent but unrecognized deparser output, renamed objects
  or extra managed indexes can require a reviewed compatibility update.

Upgrade takes transaction advisory lock (1835627057, 1) before inspection.
It serializes cooperating runners only. It cannot exclude application writes,
other DDL or direct sequence operations. Lock timeout is five seconds and
statement timeout is thirty seconds per statement. Reconciliation locks users
exclusively and advances a lagging sequence with transactional RESTART.
Migration SQL, ledger writes and postchecks commit together. A replay verifies
state without adding rows. A lock timeout requires investigation before retry.

## Recovery

On failure keep writes stopped. Inspect status and compare the ledger and
catalog with the preflight record, especially after a lost connection during
commit. An aborted transaction rolls back DDL and ledger changes. Do not
manually mark it successful. If the new schema committed and supports the old
binary, use the previously verified application release. Otherwise restore
the protected backup into a separate isolated database, verify grants, row
parity and identity state, reconcile any intervening writes and switch back
to the verified application/database pair under approval. Retain the failed
copy for investigation. Use reviewed forward fixes for subsequent changes.

## Development and synthetic rehearsal

Keep released files byte-identical. Add a new numbered transactional SQL file
and SHA-256 manifest entry, update the version-specific catalog expectations,
transition logic and fixtures, and test both upgrade and replay. Do not add
transaction control, concurrent index creation or nontransactional sequence
operations to these scripts.

```sh
python scripts/verify_postgres.py pytest -- -q tests/test_migrations.py
python -m pytest -q verification_tests/test_migration_restore.py
python -m pytest -q verification_tests/test_postgres_safety.py verification_tests/test_audit_corrections.py
python scripts/verify_postgres.py smoke-breakdown --fake
```

Restore tests use matching pg_dump and pg_restore beside the verified server
binaries. Only synthetic public relations travel through an in-memory archive.
Each target is independently validated. No application URL, external archive
or provider is needed. For provisioning failure inspect the private wrapper's
run lifecycle and follow the README recovery procedure. Reconcile disjoint
module runs against collection. Never substitute a developer database.

## Phase 1.4 verification record

The disposable PostgreSQL 14.20 runs used Python 3.14.2. The 844 backend
tests included 39 migration cases. The 67 PostgreSQL safety tests included
four restore and target-guard cases. All 34 frontend tests passed. Rehearse
with the deployment PostgreSQL major version and Render's Python 3.12.8 before
release.

On the first run of the 152-test authentication and startup group,
`test_ip_exhaustion_does_not_create_new_identifier_buckets` returned HTTP 401
on the second login attempt where the test expected HTTP 429. The other
151 tests passed. All 152 passed on a fresh disposable cluster with the
original assertion and limiter behavior unchanged. The run occurred near a
fixed-window boundary. The cause remains unconfirmed and the intermittent
failure is unresolved.
