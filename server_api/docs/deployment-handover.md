# Free Render backend deployment handover

The migration and deployment commands below are for the backend engineer who
operates the existing Free Render web service and Free Render PostgreSQL.
The intended MVP release includes Phase 3 and must reach schema **0003**
(`0003_schedule_task_links.sql`) after merge. The approved release SHA
determines the authoritative latest schema version. The branch used to prepare
this handover still expects 0002. Wait for the Phase 3 merge and review its
migration manifest and API contract at the approved SHA before using this
handover for the MVP. Build installs dependencies, and startup verifies the
schema before it runs session and limiter retention.

## 1. Operator inputs and preflight

Record these in the release ticket with secret values, tokens and user data
redacted.

- Render service and database identifiers, regions, the service's linked repo
  and branch, current live SHA, proposed full SHA, public API URL and exact
  frontend origins. Confirm who owns the service, database and approval window.
  Note Blueprint ownership and any settings an automatic sync could overwrite.
- PostgreSQL major version, Free database expiration date/time, exact
  target database and owner, migration and runtime role names, and permission
  to inspect every connection or a DBA who can do so. Identify every writer,
  including cleanup, scheduled jobs, integrations, scripts, admin tools and
  sequence consumers. Record how each is stopped and who may resume it.
- Confirm the direct external database endpoint against **Info** in the Render
  dashboard and independently verify its mapping to the database the current
  service uses. Confirm narrow database ingress for the operator, the TLS
  trust chain, and access for each role from its intended location. Keep the
  credential-bearing connection strings in the operator's secret store.
- Obtain verified ingress peer addresses/ranges and the forwarded-header
  contract from Render or the operator's existing validated configuration.
  Verify which trusted hops appear at the app boundary, how caller-supplied
  headers are handled and how ranges change. Confirm both the default Render
  URL and any custom hostname in use. Render's outbound IP ranges do not
  establish ingress trust. Unverified ingress trust blocks public auth.
  [Render inbound IP rules](https://render.com/docs/inbound-ip-rules)
- Confirm Gemini key provisioning, approved model access, quota and the
  synthetic request budget. Agree whether PDF is required for this MVP and
  who signs off on a paste-text fallback if the hosted parser fails.
- Book the downtime window, backup owner, native build and runtime check,
  tester window and rollback decision owner. Record the approved maximum
  data loss and recovery time and whether the previous binary can start and
  serve on the migrated schema. Rehearse this compatibility against a restore.

Render Free provides a single instance with 512 MB RAM and 0.1 CPU. After
15 minutes idle, the next request can take roughly a minute to wake the service.
Use a bounded readiness retry and allow time before the demo. Treat local files
as disposable, including temporary uploads. Run all database commands from
the operator's workstation. Free web services lack SSH, dashboard shell,
one-off jobs, pre-deploy commands and maintenance mode.
[Free tier](https://render.com/docs/free) ·
[Free compute allocation](https://render.com/articles/from-side-project-to-production-scaling-your-first-app) ·
[Deploy steps](https://render.com/docs/deploys) ·
[Blueprint reference](https://render.com/docs/blueprint-spec#maintenancemode)

### Operator workstation

1. Check out the approved SHA in a clean checkout. Compare the final migration
   manifest, catalog and transition logic with the last release. Carry forward
   0001 and 0002 byte-for-byte. In the final SHA confirm the manifest includes
   `0003_schedule_task_links.sql` with its reviewed checksum, catalog and
   transition checks, expected grants, data invariants, and rollback behavior.
   Record the latest expected ledger version and CLI success output from that
   SHA. Use that SHA for restore rehearsal, the production upgrade and the
   Render deployment. A build before the Phase 3 merge verifies 0002 and
   cannot migrate to 0003.
2. Confirm Python `3.12.8` and install the production pins in a fresh environment.
   Run the fake-provider and migration tests on isolated local PostgreSQL and
   run the Linux PDF suite using the [README's Bookworm recipe](../README.md#run-the-pdf-tests-from-macos).
   Use a PostgreSQL toolchain and restore server matching the target major.
   Keep the test process free of operational database and provider credentials.

   ```sh
   cd server_api
   python3.12 --version
   python3.12 -m venv .venv-release
   . .venv-release/bin/activate
   python -m pip install -r requirements.txt
   python -m pip check
   # For disposable verification only:
   python -m pip install -r requirements-dev.txt
   python scripts/verify_postgres.py pytest -- -q tests/test_migrations.py tests/test_ai_startup.py tests/test_auth_rate_limit.py tests/test_provider_lifecycle.py tests/test_gemini_provider.py
   python -m pytest -q verification_tests/test_migration_restore.py
   python scripts/verify_postgres.py smoke-breakdown --fake
   ```

   Save the SHA, Python and PostgreSQL versions, test summary, dependency
   check, and release migration inventory. Native Linux installation matters
   for psycopg's binary bundle, Pillow and other compiled wheels.
   [Render Python versions](https://render.com/docs/python-version)

## 2. Render configuration and secrets

Use the existing Render service. Compare Settings against
[`render.yaml`](../../render.yaml). A manually configured service needs the
same values in its dashboard. The Blueprint's `fromDatabase` binds the
referenced datastore's connection string and does not create a restricted
runtime role. Ensure the effective binding uses the approved runtime role
and existing datastore. If Blueprint-managed, coordinate removing or updating
the generated binding before moving `DATABASE_URL` to operator-managed secret
configuration. Confirm the effective variable after sync. Avoid applying the
Blueprint as a new service/database pair.
[Render Blueprint reference](https://render.com/docs/blueprint-spec)

| Setting | Value and provisioning |
| --- | --- |
| `ENVIRONMENT` | `production`. |
| `PYTHON_VERSION` | `3.12.8`. Keep an exact patch version. |
| `PORT` | Render supplies it, usually `10000`. The start command consumes it. |
| `DATABASE_URL` | Runtime role's direct PostgreSQL URI, `postgresql://USER:PASSWORD@HOST:PORT/DB`, with percent-encoded credentials as needed. Use the internal endpoint for same-region Render Postgres. For an external endpoint use the provider hostname, verified TLS and restricted ingress. Check the actual target and grants. |
| `CORS_ORIGINS` | Comma-separated exact deployed origins, e.g. `https://app.example.com`. Include scheme and any non-default port. Leave out paths and wildcards. |
| `AUTH_RATE_LIMIT_HMAC_KEY` | Stable, randomly generated 32-byte secret encoded as 64 hex characters. Preserve the existing value across deploy and rollback. For first provisioning, generate through the operator's secret manager or use Python `secrets.token_hex(32)` in a private session. |
| `TRUSTED_PROXY_CIDRS` | Comma-separated verified IPv4/IPv6 CIDRs or individual IPs for the trusted reverse-proxy chain. The middleware first trusts the actual socket peer and then walks `X-Forwarded-For` right to left through trusted hops. Missing or invalid values fail production settings; a valid but wrong list can collapse clients into one bucket or allow spoofing. Keep `--no-proxy-headers`. |
| `GEMINI_API_KEY` | Gemini Developer API key provisioned in Render's service environment. Required for the AI workflows in this MVP. With an empty key the app can start and AI returns `ai_not_configured`. |
| `AI_MODEL` | Optional bare model ID. Current default is `gemini-3.5-flash-lite`. Confirm the key's project can generate with the chosen model. |
| `MIGRATION_DATABASE_URL` | Workstation only. Explicit direct primary URI for the migration role. Use the runtime role's separate verified external URI for the final read-only check. Build and web startup use `DATABASE_URL`. |

Set secrets through **Environment** in the Render dashboard. Use **Save only**
to stage them without starting a deploy. Keep secrets out of Git, screenshots,
command arguments, shell history, verbose logs and release evidence. Keep
`API_PREFIX=/api` and existing validated limiter, session and AI timeout
settings. The frontend build uses `VITE_API_URL` with the HTTPS API base and
without `/api`. It must be rebuilt if the API origin changes.
[Render environment variables](https://render.com/docs/configure-environment-variables) ·
[Render system variables](https://render.com/docs/environment-variables) ·
[Gemini models and quotas by tier](https://ai.google.dev/gemini-api/docs/pricing/)

## 3. Database identity, inventory and write freeze

### Operator workstation before the freeze

Use libpq tools from a private shell with tracing disabled. Export
`MIGRATION_DATABASE_URL` for the CLI and set `RUNTIME_CHECK_URL` in that shell
from the operator's secret store. One way to keep command arguments credential-free is to place only
host, port, user and database in each external URI. Include
`sslmode=verify-full`, the verified CA via `sslrootcert=system` on supported
libpq or a trusted CA file, and an absolute `passfile` path as URI query
parameters. URI-encode query values as needed. Provision the file from the
secret store with mode 0600 and entries scoped to the exact
`host:port:database:user`. Use the exact dashboard hostname to preserve SNI
and hostname verification. For the examples below use these password-free
URIs with passfiles and no exported `PG*` overrides. The migration CLI
rejects those overrides. Restrict PostgreSQL's external IP allowlist to the
approved workstation source (and existing required sources) for the window.
[Render external connections and TLS](https://render.com/docs/postgresql-creating-connecting) ·
[PostgreSQL connection parameters](https://www.postgresql.org/docs/current/libpq-connect.html)

```sh
psql -X -v ON_ERROR_STOP=1 "$MIGRATION_DATABASE_URL" <<'SQL'
\conninfo
BEGIN READ ONLY;
SELECT current_database(), current_user, session_user,
       current_setting('server_version') AS server_version,
       pg_is_in_recovery(), current_schemas(false);
SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid();
\dn+ public
\dt+ public.*
\ds+ public.*
\dp public.*
SELECT to_regclass('public.schema_migrations') AS ledger;
COMMIT;
SQL
python -m scripts.migrate status
```

Require matching database/role, TLS enabled, `pg_is_in_recovery = f`, effective
application schemas `{public}`, and trusted ownership and CREATE privileges.
Inventory extensions, definitions, constraints, indexes, triggers, ACLs and
role memberships. If the ledger exists, record the version/name/checksum/method
rows. Match its presence and contents to prior evidence. Stop on drift,
unexpected missing history or an unapproved PostgreSQL layout. Record version,
table count, legacy constraint and identity status from the command. See the
[database migration runbook](database-migrations.md) for supported legacy shapes,
adoption checks and permissions.

### Render dashboard and other writers

1. Disable service auto-deploy and any Blueprint auto-sync, deploy hooks or
   other automation that could restart writers. Cancel pending and in-progress
   deploys and record the last successful revision. Notify testers of downtime.
2. Suspend the **web service** using Render's Dashboard project service
   selection and **Suspend** action. Keep PostgreSQL running. Suspend or
   otherwise stop every other identified writer. Browser maintenance notices,
   disabling the frontend, and an idle instance leave the API reachable.
3. Wait for Render to show **Suspended**, then verify every public API
   hostname is unavailable and the previous app has stopped serving health.
   The usual suspended response is 503. A single 503 alone can also be a cold
   start. Keep writers stopped through backup, upgrade, grants and parity.
   [Dashboard suspend/resume](https://render.com/changelog/suspend-and-resume-services-in-bulk-from-the-render-dashboard) ·
   [503 diagnosis](https://render.com/docs/troubleshooting-deploys)

### Operator workstation after suspension

```sh
psql -X -v ON_ERROR_STOP=1 "$MIGRATION_DATABASE_URL" <<'SQL'
SELECT pid, usename, application_name, backend_type, state, xact_start
FROM pg_stat_activity
WHERE datname = current_database() AND pid <> pg_backend_pid()
ORDER BY pid;
SELECT gid, owner, prepared FROM pg_prepared_xacts
WHERE database = current_database();
SQL
```

Have the DBA verify full visibility. Confirm zero application/writer
connections (including idle pools), zero prepared transactions, and only
explained administrative/read-only sessions. Repeat before the final backup
and before upgrade. Block reconnects from independent writers at their
source for the entire window. If source controls cannot reliably prevent
reconnection, the DBA must first fence the distinct writer logins
(e.g. authorized `ALTER ROLE ... NOLOGIN` plus draining their sessions),
preserving migration and restore access. Record every change and the original
login state. Stop if any writer can still connect unexpectedly. The migration
advisory lock serializes cooperating migration runners only.

## 4. Backup and restore rehearsal

**Operator workstation.** Rehearse this first with a consistent preliminary
dump to learn the duration. Repeat with a fresh authoritative dump under the
freeze. Use an encrypted workspace with restricted access. Keep the backup
outside Render's ephemeral filesystem and before free PostgreSQL expires.
Record the Free database expiry date/time from the Dashboard, finish testing
and export before it, and schedule periodic operator exports during the MVP.
Free PostgreSQL has a 1 GB storage cap, expires after 30 days, has
no managed backups, and becomes inaccessible at expiry. The 14-day grace
period is for paid recovery before deletion. Plan within the accessible window.
[Render Free PostgreSQL](https://render.com/docs/free#free-render-postgres) ·
[Render backup and recovery](https://render.com/docs/postgresql-backups)

```sh
umask 077
# Run inside an access-controlled directory on encrypted storage.
BACKUP_DIR="$(mktemp -d ./release-backup.XXXXXXXX)"
pg_dump --format=custom --file="$BACKUP_DIR/database.dump" "$MIGRATION_DATABASE_URL"
pg_dump --schema-only --file="$BACKUP_DIR/schema.sql" "$MIGRATION_DATABASE_URL"
pg_restore --list "$BACKUP_DIR/database.dump" > "$BACKUP_DIR/archive.list"
(cd "$BACKUP_DIR" && shasum -a 256 database.dump schema.sql > SHA256SUMS)
```

Check every exit status and inspect the archive list for table data, owned
sequences/sequence values, constraints and ledger if present. Preserve roles,
membership, ownership and ACL mappings separately using the inventory and an
authorized DBA. Keep role password hashes out of the release artifacts.

Provision a new, empty, isolated PostgreSQL database on the matching major
version, with matching extensions and locale/collation. Set
`REHEARSAL_URL` to its verified direct connection (credential-free URI
arguments as above). Independently confirm its host/database/OID and
isolation before restoring. Restore as the designated local owner and
reapply reviewed runtime grants in that test database before the role check.

```sh
(cd "$BACKUP_DIR" && shasum -a 256 -c SHA256SUMS)
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges \
  --dbname="$REHEARSAL_URL" "$BACKUP_DIR/database.dump"
MIGRATION_DATABASE_URL="$REHEARSAL_URL" python -m scripts.migrate status
```

Compare source and restored counts and deterministic, ordered row hashes
before running the rehearsal upgrade. Under the freeze or on an isolated
copy, stream an explicitly ordered JSON projection into a hash. Use Bash
with `pipefail` and confirm each command succeeds. For the restore comparison,
run the same query once per URL.

```bash
set -o pipefail
psql -X -q -v ON_ERROR_STOP=1 "$MIGRATION_DATABASE_URL" -c \
  'COPY (SELECT row_to_json(u) FROM (SELECT id, name, email, password_hash, created_at FROM public.users ORDER BY id) u) TO STDOUT' \
  | shasum -a 256
```

Repeat for all present business tables (group by owner or use an ordered
owner/key stream), limiter buckets and capacity singleton. Include session
digests and expiries, step ordering/completion, raw calendar dates and times,
and Phase 3's agreed projection. Once restore parity passes, run:

```sh
MIGRATION_DATABASE_URL="$REHEARSAL_URL" python -m scripts.migrate upgrade &&
MIGRATION_DATABASE_URL="$REHEARSAL_URL" python -m scripts.migrate check &&
MIGRATION_DATABASE_URL="$REHEARSAL_URL" python -m scripts.migrate upgrade
```

Repeat parity on the migrated copy with the same existing-column projection
and key order. Record counts, parity results and any approved transformation
without sharing protected hashes or raw data. Confirm the ledger and sequence
state, including `users_id_seq` next-value safety without consuming a value.
Prove restore and replay before live upgrade approval. Record checksum
verification, recovery timestamp, archive location/owner and restore duration.
Stop on dump, restore or parity failure.

## 5. Upgrade and cutover

### Operator workstation while writes are frozen

After approval of target, SHA, backup and window, repeat identity, session and
inventory checks. Run the following in order using the release SHA and the
migration-owner URL already verified above.

```sh
python -m scripts.migrate status &&
python -m scripts.migrate upgrade &&
python -m scripts.migrate check &&
python -m scripts.migrate status
```

For the Phase 3 release expect the status to become current at numeric version
`3`, a successful read-only check, no pending identity repair and a version-3
ledger row for `0003_schedule_task_links` with the manifest checksum. Match
the exact CLI output to the rehearsal from the approved SHA. If that SHA
contains further approved migrations, expect its latest manifest version and
all intervening ledger entries. Check checksums, post-migration catalog, row
parity and identity state before application startup can run retention.
Record exit codes and redacted results.
On any error or interrupted connection, keep suspension in place and follow
recovery below.

The DBA then verifies `CONNECT` to the target, `USAGE` on public,
application table DML on the managed business and limiter tables, `SELECT`
on the ledger and `SELECT, USAGE` on `users_id_seq`. Apply and verify any
additional grants identified for 0003 in the approved release. Keep DDL and
ledger writes with the owner.
Check that the runtime login's effective search path is public alone. Run:

```sh
MIGRATION_DATABASE_URL="$RUNTIME_CHECK_URL" python -m scripts.migrate check
```

Expect the same verified version. The CLI check proves catalog and read
access. Check DML privileges separately and prove the workflows with
synthetic writes after deployment.

### Render dashboard

1. Confirm root directory `server_api`, native Python, Free compute and
   `/health` as the health check. The commands in **Settings** are:

   ```sh
   # Build
   pip install -r requirements.txt

   # Start
   uvicorn app.main:app --workers 1 --lifespan on --log-config uvicorn-logging.yaml --host 0.0.0.0 --port $PORT --no-proxy-headers
   ```

   Explicitly use one Uvicorn process even if Dashboard settings provide
   `WEB_CONCURRENCY`. Each extra process duplicates concurrency limits,
   background cleanup and memory. Keep migrations out of build and startup.
2. Stage settings and confirm what **Resume** will start for this service.
   Assume the old revision could start until Render shows the selected SHA
   is live. Resume only after proving the prior deploy is safe against the
   verified upgraded database (including a tested startup refusal before it
   can write), or after the DBA has fenced its database
   credentials separately and verified that only the selected deploy can
   receive the writable runtime URL. If using a fence, rehearse resume and
   deploy ordering, including a failed build. A prior revision sharing the
   exact same writable credential is not fenced. If neither path is proven,
   keep the service suspended pending a safe cutover plan.
3. Resume and use **Manual Deploy → Deploy a specific commit** for the
   approved SHA if it isn't already the deploying revision. Watch events,
   build logs and startup to confirm the Python/dependency build succeeded,
   which SHA is live, a single Uvicorn process, startup completion and a
   passing HTTP health check. A failed new deploy can leave an earlier
   revision serving. Confirm the SHA in Render instead of inferring it from
   an HTTP 200. Keep auto-deploy disabled until an operator owns subsequent
   schema changes. On this free service resume can reopen direct API traffic
   once an instance is healthy. Approve that before resuming. Keep testers
   paused until the checks pass and keep independent writers stopped.
   [Deploying a specific commit](https://render.com/docs/deploys#deploying-a-specific-commit) ·
   [Health checks](https://render.com/docs/health-checks)

## 6. Hosted smoke tests

Run from the **operator workstation** after account and release approval,
using two disposable synthetic accounts, unique fixtures and scoped Gemini
budget. Confirm the selected SHA in Render and record request times, route,
status and safe result markers. Never record tokens, passwords or provider
headers. Prefer the frontend or the API's `/docs` to enter synthetic
credentials and to follow the deployed schemas. Retain the corresponding
redacted Render events, restart counts and resource metrics.

### Health, CORS and authentication

- Fetch `GET /health` at the HTTPS API base. Expect 200 with
  `{"status":"ok","environment":"production"}` once warm. Repeat after
  cold start with bounded retries. This is an HTTP liveness response. The
  lifespan check and authenticated database calls establish schema and
  database readiness separately.
- Send a preflight to `/api/auth/me` from the frontend origin for `GET` with
  `Access-Control-Request-Headers: authorization`. Expect the exact
  `Access-Control-Allow-Origin` and allowed header. A preflight from a
  different origin must fail without that origin being granted access. Test
  browser sign-in against the actual deployed frontend.
- `POST /api/auth/register` returns 201. `POST /api/auth/login` returns 200.
  `GET /api/auth/me` returns 200 with the current bearer token and 401
  without a token. `POST /api/auth/logout` returns 204 and the revoked token
  then gets 401 on `/api/auth/me`.
- On a coordinated window and dedicated egress addresses, exercise bad login
  against one synthetic identity (default IP/email cap is 10 attempts per
  900-second fixed window). Expect 401 before exhaustion and then 429 with
  a positive `Retry-After` header. Start away from the window boundary and
  account for preceding attempts. Verify that adding an operator-supplied
  synthetic `X-Forwarded-For` header does not escape the same exhausted bucket,
  and that a second verified real source IP can still receive 401 with the
  same test identity below the global email limit. Stop after enough
  requests to establish the behavior. Validate per-client separation and
  spoof rejection on every ingress path users can reach.

### Gemini and PDF

1. Establish a text baseline with authenticated
   `POST /api/captures/extract`, JSON
   `{"text":"Submit the synthetic demo checklist tomorrow.","timezone":"Africa/Lagos"}`.
   Expect 200 and a reviewable draft with a coherent title and due date.
   Compare `GET /api/tasks` before/after to prove no task was created.
   Key/model/quota/network failures appear only when generation is requested.
   Record configured model, elapsed time and status/safe code. Exercise image
   capture or breakdown using synthetic input if included in the demo.
2. From a local environment with development dependencies, generate a
   text-layer PDF and a raster-only control from the repository's fixtures.

   ```sh
   cd server_api
   SYNTHETIC_DIR="$(mktemp -d)"
   PYTHONPATH=tests python - "$SYNTHETIC_DIR" <<'PY'
   from pathlib import Path
   import sys
   from test_pdf_extraction import pdf_bytes

   directory = Path(sys.argv[1])
   (directory / "text.pdf").write_bytes(pdf_bytes("Submit the synthetic demo checklist tomorrow."))
   (directory / "raster.pdf").write_bytes(pdf_bytes(False))
   PY
   ```

   Send each to authenticated `POST /api/captures/extract-file` as
   multipart, with `file` of type `application/pdf` and
   `timezone=Africa/Lagos`. The raster control should yield 415
   `capture_pdf_no_text` without a Gemini call. The text PDF should yield
   200 with a reviewable draft and unchanged task count. The raster control
   helps separate isolation/worker failures from Gemini failures.
3. The worker requires Linux, subprocess creation, usable rlimits,
   `prctl` and seccomp filter installation through `libseccomp.so.2`.
   A Bookworm library dependency and an offline passing sandbox test are
   useful evidence. Hosted filter permissions still require the endpoint
   check. A lone warm raster control returning 503
   `capture_pdf_unavailable` after a healthy authenticated text baseline
   warrants checking the native runtime, library and filter support with
   Render. Use paste-text capture if PDF is optional and the release owner
   agrees. Preserve confinement. A runtime package change is justified
   if evidence confirms the library is absent.
   [Render native runtimes](https://render.com/docs/native-runtimes) ·
   [Debian Bookworm APT dependencies](https://packages.debian.org/bookworm/apt)
4. Measure idle and post-start memory, then single PDF and single Gemini
   requests. Repeat a controlled overlap with two synthetic PDF requests
   and two independent Gemini requests using multiple test accounts and
   safe quota. Use a typical multi-page PDF within the supported 5 MB,
   10-page, 10,000-character limits as well as the small fixture. Include
   `/health` and an authenticated read during overlap. Check memory/CPU,
   timings, platform event history, OOM/137, restarts, and whether freed
   capacity serves subsequent requests. PDF has two subprocess slots,
   each with a 192 MiB address-space cap and a 10-second wall timeout.
   The provider has two separate subprocess slots. One file request parses
   before calling Gemini, but different requests can overlap, and the API,
   upload buffers and other work share the 512 MB budget. Address-space caps
   alone cannot establish aggregate resident memory. Capture dashboard
   memory peaks over several samples and leave margin for brief spikes and
   cold starts. Bounded busy errors under deliberate excess load should
   recover. Restart, OOM, sustained health failure or recurring timeouts
   at the intended concurrency block PDF sign-off. If PDF is required,
   confirm the cause and try a reviewed, lower PDF concurrency if memory
   or CPU is the constraint before considering a different runtime tier.
   [Render service metrics](https://render.com/docs/service-metrics) ·
   [Render deploy and exit troubleshooting](https://render.com/docs/troubleshooting-deploys)

**Local preflight evidence.** On Python 3.12.8 Bookworm, the seccomp isolation
test passed. A network-disabled probe with a 512 MiB memory cap and uncapped
CPU parsed two 4.5 MB, 10-page PDFs alongside two idle SDK-loaded subprocesses.
It peaked at about 197 MiB with no OOM events. With a 0.1 CPU cap, one attempt
hit the PDF wall timeout during that overlap and a follow-up hit its 35-second
SDK startup probe deadline. The tests used synthetic documents and no provider
requests. Use the hosted serial and overlap checks to establish usable latency
and memory headroom before promising PDF capture. For an optional PDF workflow,
the release owner can accept paste-text capture if the hosted gate fails.

### Calendar and tasks

- Create a uniquely named synthetic task with ordered subtasks
  (`POST /api/tasks`, 201). Read, edit, complete/reopen and reload it. Confirm
  step order and completion persistence. Verify a second account cannot
  read or mutate the first account's task or schedule.
- Create and list a synthetic schedule (`POST /api/schedules`, 201), edit
  its time and reload the calendar using `Africa/Lagos`. Check dates,
  ordering and placement against the authored times. Verify overlap returns
  409 with existing entries unchanged. Test delete (204) and check that the
  schedule is absent after reload.
- Exercise the Phase 3 task/calendar linkage through the frontend and deployed
  API contract. Confirm create or
  link, visible association on both views after reload, reschedule/edit,
  completion/reopen and unlink/delete semantics against the agreed contract.
  Test one ownership denial, an overlap, and any atomic batch rejection.
  Check adopted rows and Phase 3 linkage invariants on the restored copy
  before production. Record the frontend release and synthetic IDs,
  expected and actual states and response codes.
- Delete the synthetic schedule and task records and revoke the synthetic
  sessions. Dispose of test accounts through the approved operator process.
- Close the temporary external database ingress rule when operator access is
  no longer required for the release window. Remove temporary credential
  files, retain the sealed backup according to the agreed retention window,
  and record the resulting allowlist and service state.

## 7. Failure and rollback

- **Freeze or backup cannot be verified:** Keep the database unchanged.
  Resolve unknown writers or target identity and repeat the checkpoint.
  Resume the confirmed prior release if the window ends before upgrade.
- **Upgrade or check fails:** Keep writes frozen. Run read-only `status`
  and compare the catalog and ledger against the backup record before any
  retry, especially after a lost connection during commit. The runner's
  DDL and ledger are transactional. Investigate lock/statement timeouts,
  missing grants, schema drift or layout/version mismatch. Use the
  [migration runbook](database-migrations.md); never force-stamp history.
- **Schema committed and deploy failed:** Keep or restore suspension if an
  earlier revision may be serving unsafely. Prefer the prior build only
  after verifying it against the actual schema and effective environment.
  Render Free offers rollback to the two most recent previous deploys.
  Rollback can reuse the old start command, health path and environment
  variables, including the old database URL. Check those values privately
  before doing it. When targeting a restored database, select the prior SHA
  in a fresh deploy with the verified restored URL and matching config.
  [Render Free rollback limit](https://render.com/docs/free) ·
  [Render rollback behavior](https://render.com/docs/rollbacks)
- **Committed schema incompatible with previous build:** Freeze again if
  publicly serving. Preserve the failed/current database and latest
  snapshot. Restore the sealed pre-migration backup into a separate
  verified empty database. Reapply ownership and role grants, verify row
  parity and identity state, and account for every write after the snapshot
  before approving a switch to the verified prior app/database pair. For a
  legacy app, require its restored layout and startup baseline to match the
  rehearsal. Preserve the original database for reconciliation and avoid an
  in-place overwrite. If cutover recovery requires Render to reach the
  restored copy, confirm the recovery target's accessibility and same-region
  connectivity in advance. Free Render Postgres allows only one free
  database per workspace. A local restore proves the backup, while a
  deployable recovery target is a separate operator checkpoint.
  [Free database limits](https://render.com/docs/free#free-render-postgres)
- **Hosted smoke fails:** Inspect proxy/CORS/DB access and provider safe
  codes, runtime sandbox outcomes and metrics. Suspend again for failures
  that expose users to incorrect auth, data or availability behavior.
  Record decision, timestamp, SHA, database, exposure/write window,
  restore or rollback evidence and final health/auth results. Reopen testing
  after passing the agreed checks. Re-enable any independent writers only
  when their compatibility and roles have been verified.
