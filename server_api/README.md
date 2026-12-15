# Make It Happen — API

The FastAPI backend for Make It Happen. It handles account registration, login,
session validation, logout, and reviewable AI task drafts for the React frontend.

## Stack

- FastAPI
- Pydantic v2 / pydantic-settings
- PostgreSQL 14+ (via `psycopg` 3)
- Uvicorn

Authentication uses opaque bearer tokens. Passwords are hashed with
PBKDF2-HMAC-SHA256, and only SHA-256 digests of session tokens are stored.

## Prerequisites

- Python 3.11 or newer
- pip
- A PostgreSQL 14+ database and its connection URL

## Getting started

These examples assume an empty local database. Set `MIGRATION_DATABASE_URL`
in the shell to the explicit PostgreSQL URI for the schema owner and configure
`DATABASE_URL` for the same database in the API environment. The migration CLI
ignores dotenv files. For an existing database, follow the
[migration and recovery runbook](docs/database-migrations.md) first.

### Windows

```bat
cd server_api
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
python -m scripts.migrate status
python -m scripts.migrate upgrade
python -m scripts.migrate check
uvicorn app.main:app --log-config uvicorn-logging.yaml --reload --port 8000
```

### macOS / Linux

```bash
cd server_api
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m scripts.migrate status
python -m scripts.migrate upgrade
python -m scripts.migrate check
uvicorn app.main:app --log-config uvicorn-logging.yaml --reload --port 8000
```

Open:

- API root: `http://localhost:8000`
- Health check: `http://localhost:8000/health`
- Interactive docs: `http://localhost:8000/docs`
- OpenAPI schema: `http://localhost:8000/openapi.json`

The Uvicorn configuration sends application and server diagnostics to stderr
and access logs to stdout. Application imports leave host logging settings alone.

Startup verifies the migrated schema before starting retention cleanup.

## Environment variables

Create `server_api/.env` from `server_api/.env.example`:

```env
APP_NAME=server_api
ENVIRONMENT=development
API_PREFIX=/api
CORS_ORIGINS=http://localhost:5173
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/make_it_happen
SESSION_EXPIRE_DAYS=7
```

| Variable | Default | Description |
| --- | --- | --- |
| `APP_NAME` | `server_api` | Name shown in the API docs |
| `ENVIRONMENT` | `development` | Environment label returned by `/health` |
| `API_PREFIX` | `/api` | Prefix for authentication and domain routes |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated allowed frontend origins |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/make_it_happen` | PostgreSQL connection string |
| `SESSION_EXPIRE_DAYS` | `7` | Lifetime in days for newly issued sessions |

For local development, set `CORS_ORIGINS=http://localhost:5173`. To allow
multiple frontend deployments, list each browser origin explicitly.

```env
CORS_ORIGINS=http://localhost:5173,https://your-frontend.vercel.app
```

Use each browser's serialized origin: HTTP or HTTPS, a host and its optional
port. Surrounding whitespace and trailing slashes are stripped. Wildcards,
paths, queries, fragments and user information are rejected at startup. An empty
setting allows no cross-origin browsers. Origin matching includes the scheme
and port. Restart the API after changing its environment.

### Render deployment

Complete the [authorized migration procedure](docs/database-migrations.md)
before starting a new release. Render starts Uvicorn with lifespan enabled.
A restart never runs an upgrade.

The repository root contains a `render.yaml` blueprint that creates a Python web
service and a Render PostgreSQL database. Secure production startup requires
`ENVIRONMENT=production`, `DATABASE_URL`, `CORS_ORIGINS`,
`AUTH_RATE_LIMIT_HMAC_KEY`, and `TRUSTED_PROXY_CIDRS`. The blueprint sets the
environment and database connection; configure the remaining values in the
Render dashboard before deploying:

1. Set `CORS_ORIGINS` to the exact deployed frontend origin(s).
2. Generate a dedicated key on a trusted local machine with
   `python -c "import secrets; print(secrets.token_hex(32))"`. Enter the resulting
   64-hex-character value as `AUTH_RATE_LIMIT_HMAC_KEY` in Render's secret
   environment settings. Do not put the value in source control, a ticket, or
   logs. Configure the identical key on every instance; do not generate one at
   process startup. Rotation resets the limiter's ability to match prior
   digests, so coordinate rotation across all instances.
3. Verify the actual deployment proxy addresses and whether the proxy overwrites
   or appends `X-Forwarded-For`. Configure only the verified direct-proxy
   addresses/CIDRs in `TRUSTED_PROXY_CIDRS`; do not guess Render's topology or
   configure a blanket range. Uvicorn proxy-header processing is disabled so
   only the application's explicitly trusted-proxy middleware interprets that
   header.
4. Leave `DATABASE_URL` linked to the Render PostgreSQL database. Use its
   Internal Database URL when the services share a region.
5. Set `GEMINI_API_KEY` only if AI routes should be enabled; it is not required
   for authentication hardening.

If creating services manually, provide the same required variables. The
`AUTH_LOGIN_IP_LIMIT`, `AUTH_LOGIN_IP_EMAIL_LIMIT`, `AUTH_LOGIN_EMAIL_LIMIT`,
`AUTH_LOGIN_WINDOW_SECONDS`, `AUTH_REGISTER_IP_LIMIT`,
`AUTH_REGISTER_EMAIL_LIMIT`, `AUTH_REGISTER_WINDOW_SECONDS`, and
`AUTH_RATE_LIMIT_MAX_ROWS` settings are optional validated overrides; defaults
are 20/10/50 login attempts per 900 seconds, 10/3 registration attempts per
3600 seconds, and 100,000 active counter rows. Missing or malformed HMAC-key
configuration makes authentication admission fail closed; production also
fails startup if the key or trusted proxy list is absent or invalid.

Render service settings:

- Root directory: `server_api`
- Build command: `pip install -r requirements.txt`
- Start command: `uvicorn app.main:app --log-config uvicorn-logging.yaml --host 0.0.0.0 --port $PORT --no-proxy-headers`
- Health check path: `/health`
- One instance is still recommended because the separate AI usage limiter is process-local; authentication limits are PostgreSQL-backed and shared across instances.

Set the frontend's build-time `VITE_API_URL` to `http://localhost:8000`
locally or to the public HTTPS Render base URL in production. Use the base
without a trailing slash or `/api`; the client service paths already supply
`/api`. Rebuild the frontend after changing this setting.

The API answers browser `OPTIONS` preflights without a session. The browser
must receive its exact origin in `Access-Control-Allow-Origin` and permission
for the requested method and headers, including `Authorization` and
`Content-Type` when requested. The browser can also read AI rate-limit
`Retry-After` headers from allowed origins. Actual protected requests need a
valid bearer session.

## API endpoints

All auth routes are prefixed with `/api`. The calendar/task relationship contract
and frontend handoff are documented in [Calendar and task integration](docs/calendar-task-integration.md).

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | No | Service name and status |
| `GET` | `/health` | No | Health check |
| `POST` | `/api/auth/register` | No | Create an account and start a session |
| `POST` | `/api/auth/login` | No | Sign in and start a session |
| `GET` | `/api/auth/me` | Bearer | Return the current user |
| `POST` | `/api/auth/logout` | Bearer | Revoke the current session |

### Register

Submit a name of 2–60 characters after trimming, a valid email of at most 254
characters after trimming and lowercasing, and a password of 8–128 characters
with at least one ASCII uppercase letter and one ASCII digit. Password whitespace
is preserved. An existing normalized email returns `409`, including when
two registrations arrive concurrently. The account and initial session are
committed together before the API returns `201`.

```http
POST /api/auth/register
Content-Type: application/json

{
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "password": "Password1"
}
```

Response `201`:

```json
{
  "access_token": "opaque-session-token",
  "token_type": "bearer",
  "user": {
    "id": 1,
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "created_at": "2026-01-01T12:00:00+00:00"
  }
}
```

### Login

```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "ada@example.com",
  "password": "Password1"
}
```

Response `200` uses the same shape as register and starts a separate session.
Login accepts a submitted email of 3–254 characters, then trims and lowercases
it. The password can be 1–128 characters and keeps its original whitespace.
Wrong passwords and unknown accounts both return `401` with the same error.

### Current user

```http
GET /api/auth/me
Authorization: Bearer <access_token>
```

Response `200` contains the public user object (`id`, `name`, `email`,
`created_at`). This request can verify a restored session. Send the opaque
token as a bearer credential on protected requests. The API rejects a token at
its expiration timestamp and afterward. Expired session rows are retained in
PostgreSQL. Physical cleanup is deferred.

### Logout

```http
POST /api/auth/logout
Authorization: Bearer <access_token>
```

Returns an empty `204 No Content` after the session revocation commits.
Requests using the revoked token then receive `401`, including repeated
logout. Other sessions remain valid.

### Errors

| Status | Meaning |
| --- | --- |
| `401` | Missing, invalid, expired or revoked session, or invalid credentials |
| `409` | Email already registered |
| `422` | Invalid registration or login request |

Authentication validation errors return a `detail` array with field
locations, messages and error types (`loc`, `msg`, `type`). Submitted
values and request bodies are omitted, including for malformed JSON.

## Database

PostgreSQL stores `users`, `sessions`, `auth_rate_limits`,
`auth_rate_limit_capacity`, `tasks`, and `subtasks`:

```text
users
  id, name, email (unique), password_hash, created_at

sessions
  token_hash (primary key), user_id, created_at, expires_at

auth_rate_limits
  scope, HMAC key digest, fixed-window duration/start/expiry, attempts
  (composite primary key; indexed expiry; bounded active-row count)

auth_rate_limit_capacity
  singleton active-row counter used to enforce the configured table bound

tasks
  id (UUID text), user_id, title, description, category, priority, status,
  due_date, estimated_minutes, created_at, updated_at, completed_at

subtasks
  id (UUID text), task_id, title, estimated_minutes, position, completed_at
```

The migration ledger tracks the business schema and authentication limiter
tables. The limiter uses a composite primary key, expiry index and capacity
singleton. `token_hash` is the SHA-256 digest of the
bearer token. Expired sessions and limiter rows are removed in bounded batches
of at most 500 each at startup and every 15 minutes. Dropping the database resets
all accounts and limiter state.

## Project structure

```text
server_api/
├── app/
│   ├── routers/
│   │   ├── __init__.py
│   │   └── auth.py          # Register, login, me, logout
│   ├── __init__.py
│   ├── config.py            # Environment settings
│   ├── database.py          # PostgreSQL connections and schema
│   ├── dependencies.py      # Bearer-token dependency
│   ├── main.py              # FastAPI app, CORS, lifespan
│   ├── schemas.py           # Pydantic models and validation
│   └── security.py          # Password hashing and token helpers
├── .env.example
├── .gitignore
├── requirements.txt
└── README.md
```

## Manual API test

With the server running:

```bash
curl -X POST http://localhost:8000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Ada Lovelace","email":"ada@example.com","password":"Password1"}'
```

Copy the returned `access_token`, then:

```bash
curl http://localhost:8000/api/auth/me \
  -H "Authorization: Bearer <access_token>"
```

## Security notes

- `.env` files are gitignored; database credentials live only in the environment.
- Passwords are never stored or returned in plain text.
- Session tokens are random, revocable, and stored only as hashes.
- Sessions expire after `SESSION_EXPIRE_DAYS`.
- Set `CORS_ORIGINS` explicitly in production; avoid wildcards.
- Serve the API over HTTPS in production so bearer tokens are encrypted in
  transit.
- The SPA stores its token in `localStorage`. For stricter XSS protection,
  move to secure, http-only cookies with CSRF protection.
- Add rate limiting (for example at the reverse proxy) before exposing the
  login endpoint publicly.

PostgreSQL supports multiple API instances, but the AI usage limiter is still
process-local. Run a single instance or replace the limiter before scaling out.

## Troubleshooting

- **`ModuleNotFoundError: No module named 'app'`** — run commands from the
  `server_api/` directory.
- **CORS errors** — add the exact frontend origin to `CORS_ORIGINS` and restart
  Uvicorn.
- **`Address already in use`** — stop the process on port 8000 or run
  `uvicorn app.main:app --log-config uvicorn-logging.yaml --reload --port 8001`.
- **Forgot password is not implemented** — only register, login, session
  validation, and logout are currently supported.

## AI text extraction (issue #8)

`POST /api/captures/extract` returns transient, editable suggestions. It requires
the same opaque bearer session as `/api/auth/me`. It does not save tasks, perform
task/subtask CRUD, or change authentication data during successful extraction.
No frontend changes, uploads, task breakdown or automatic model fallback are
included. Users must review and confirm drafts before a separate task-create call.

### Configuration and installation

Install `requirements.txt` in a Python 3.11+ virtual environment; install
`requirements-dev.txt` for tests. The official SDK is pinned to
`google-genai==3.8.0`, with its runtime dependencies pinned consistently with the
existing requirements file. `tzdata` supplies IANA timezone data where the OS does
not. Keep the Gemini key only in backend environment variables or the backend
`.env`; never use a `VITE_` variable for it. `.env.example` contains no credentials.

| Variable | Default | Bounds / meaning |
| --- | --- | --- |
| `GEMINI_API_KEY` | Empty | Backend secret; missing/blank key yields `503 ai_not_configured` |
| `AI_MODEL` | `gemini-3.5-flash-lite` | Explicitly choose `gemini-3.8-flash` if desired; no fallback |
| `AI_TIMEOUT_SECONDS` | `30` | Greater than 0, at most 120; SDK timeout plus overall async deadline |
| `AI_MAX_OUTPUT_TOKENS` | `4096` | 256–8192; token truncation is an unusable result, never a partial success |
| `AI_REQUESTS_PER_WINDOW` | `5` | 1–100 attempts per authenticated user per sliding window |
| `AI_RATE_WINDOW_SECONDS` | `60` | 1–86400 seconds |
| `AI_RATE_MAX_USERS` | `10000` | 1–100000 active user entries; admission fails closed when full |

These are conservative application defaults, not a claim about the account's
Gemini quota. Failed provider attempts consume the application allowance; invalid
input and authentication failures do not. Each reservation is atomic under a
lock, so concurrent requests share the limit. Expired entries are pruned on access;
state is bounded even while idle. An active entry is never evicted to admit a new
user. Limits reset on restart and are not shared across workers/instances: run one
backend process for this MVP, and replace the limiter before scaling out.

Gemini runs in a short-lived local Python subprocess (not a separate service).
This is the smallest isolation boundary that can terminate a stuck synchronous
SDK constructor or cleanup: cancelling a thread cannot stop that thread. The
API event loop performs only asynchronous process/pipe operations. Credentials
and prompts travel through stdin, never command arguments or temporary files;
child stderr is discarded and its environment does not inherit Gemini keys.
The child uses the official async SDK generation method, structured output and
one attempt (`HttpRetryOptions(attempts=1)`). No retries or fallback are added.

The parent deadline includes process startup, SDK initialization, generation and
normal SDK cleanup. On timeout or request cancellation it immediately kills an
existing worker; a worker still being spawned is killed as soon as its handle
arrives, before any request is sent. Reaping happens asynchronously and retains
its concurrency slot until exit. At most two workers (including cancelled work)
can exist per API process; additional requests receive `503 ai_unavailable`.
Normal success/failure closes both SDK clients before returning a result. A
forced kill releases local sockets and memory through the OS rather than Python
finally blocks. Constructor failures also end the process, releasing partial
resources. There is no pool of unbounded abandoned threads.

This is an application deadline, not a hard real-time OS guarantee: event-loop
scheduling, OS process creation and reaping can be delayed by the kernel. A stuck
reap holds one of the two slots rather than permitting more background work.
Killing a local request cannot revoke generation already received by Gemini or
refund its quota. The single-instance deployment must permit subprocess creation.
SDK import/startup adds latency within the configured budget.

Missing credentials do not prevent startup or non-AI routes. Authentication uses
the existing dependency/helpers; the successful auth read leaves no database
transaction active during the external request.

### API and frontend handoff (#13)

```http
POST /api/captures/extract
Authorization: Bearer <access_token>
Content-Type: application/json

{
  "text": "Prepare the showcase by Thursday. Bring the demo phone.",
  "timezone": "Africa/Lagos"
}
```

Both fields are required and strictly typed. Text must contain a non-whitespace
character and be at most 10,000 characters (measured before trimming). Timezone
must be a supported IANA identifier; for browsers use
`Intl.DateTimeFormat().resolvedOptions().timeZone`. Extra fields are rejected.

With server reference date December 8, 2026, a successful `200` response is:

```json
{
  "drafts": [
    {
      "title": "Prepare the showcase",
      "description": "Bring the demo phone.",
      "due_date": "2026-12-10",
      "warnings": [],
      "subtasks": [
        {"title": "Charge and test the demo phone", "estimated_minutes": 15},
        {"title": "Rehearse the showcase walkthrough", "estimated_minutes": 30}
      ],
      "resources": [
        {
          "title": "Android device testing checklist",
          "url": "https://developer.android.com/studio/test",
          "reason": "Checklist for a reliable demo device setup."
        }
      ]
    }
  ],
  "warnings": []
}
```

A valid capture with no actionable information returns `200`:

```json
{"drafts": [], "warnings": []}
```

`title`, `description`, `due_date` and `warnings` are always present. Titles are
trimmed and 2–100 characters; descriptions are strings up to 500 characters.
Deadlines are real `YYYY-MM-DD` calendar dates or `null`. There are at most five
drafts. Each warning list (both general and per draft) has at most five trimmed,
nonblank strings, each at most 200 characters. Additional fields and type
coercion are rejected. Generated JSON is independently validated with Pydantic;
malformed output is never repaired or partially accepted. Raw generated JSON is
also capped at 32,768 characters.

Each draft may also carry optional `subtasks` and `resources` enrichment, both
defaulting to `[]` when the provider omits them:

- `subtasks` holds up to five `{"title": …, "estimated_minutes": …}` items for
  the draft itself. Titles are trimmed and 2–100 characters;
  `estimated_minutes` is `1`–`1440` or `null`. Malformed or duplicate steps
  (including a step that repeats the draft title) are dropped rather than
  failing the whole capture.
- `resources` holds up to three `{"title": …, "url": …, "reason": …}` links to
  helpful public websites. `title` is 2–120 characters, `url` must be an
  absolute `https://` URL on a public hostname (no credentials, no IP
  addresses), and `reason` is at most 200 characters. Unsafe, non-HTTPS,
  malformed or duplicate links are dropped; enrichment never fails the
  extraction.

These enrichments are suggestions only. They are transient, are never written
to the database by extraction, and remain part of the editable review stage.
The frontend re-checks links before rendering, opens them in a new tab with
`rel="noopener noreferrer"`, and still requires explicit confirmation before
saving drafts, steps or links.

The backend computes the local date from an aware server clock and the supplied
timezone, then supplies date, weekday and timezone separately from capture text.
The model resolves relative deadlines against that reference. A bare weekday is
the upcoming occurrence including today; “this” weekday refers to the current
Monday–Sunday week, and “next” weekday to the following week. Unclear/conflicting
wording should yield `null` plus a warning. A missing deadline yields `null` without
requiring a warning. Explicit times stay in the description; date-only deadlines are never
converted to UTC. Actual extraction accuracy requires live verification and user
review, even when JSON is valid.

Application errors have top-level `detail` and `code`, without nested `detail`:

```json
{
  "detail": "Suggestions took too long. Your input is still available.",
  "code": "ai_timeout"
}
```

| Status | Code | Frontend action |
| --- | --- | --- |
| 401 | Existing auth contract: `detail` only | Reauthenticate; preserve input |
| 422 | `invalid_request` | Correct text/timezone; `detail` is a sanitized FastAPI-style error list |
| 429 | `ai_usage_limit` | Wait for `Retry-After` seconds; retain input |
| 502 | `ai_invalid_output` | Offer manual entry or a user-initiated retry |
| 502 | `ai_refused` | Rephrase or enter tasks manually |
| 503 | `ai_not_configured` | Manual entry; backend configuration needed |
| 503 | `ai_unavailable` | Manual entry or retry later |
| 503 | `ai_upstream_quota` | Retry later; upstream quota/rate limits are not application 429s |
| 504 | `ai_timeout` | Preserve input and offer manual entry/retry |

Display pending state while extracting and prevent duplicate submission. Allow a
frontend timeout slightly longer than the configured backend timeout so the 504
can arrive. Keep source text and reviewed candidates on every failure; neither is
recoverable from this stateless endpoint. Treat zero drafts as an empty state,
not an error. Render warnings and draft text as plain text. Keep candidates in
React state, let users edit/discard them, and send only explicitly confirmed
candidates to the separately implemented task-create endpoint. Handle uncertain
save outcomes by reconciliation before repeating a save; extraction itself never
creates tasks. Browser integration and save behavior belong to #13/#5.

OpenAPI at `/docs` and `/openapi.json` documents bearer auth, bounds, request and
success/empty examples, sanitized 422s, and every AI error code.

### Reusable adapter for #9 and #10

`app.ai.provider.StructuredProvider` is a small structural protocol:

```python
async def generate_json(
    *, system_instruction: str, content: str, schema: dict[str, Any],
    image: ImagePart | None = None,
) -> str: ...
```

`GeminiProvider(settings)` supervises the bounded worker process.
`app.ai.worker.SDKWorker(settings, client_factory=...)` owns SDK operations and
translates errors into `AIError`; its factory seam is for offline unit tests. `ExtractionService(provider, clock=...)` builds the
extraction prompt and validates the raw JSON. Override `get_extraction_service`
in FastAPI tests or pass a fake provider directly. There is no inheritance tree
or second provider. Use `response_mime_type="application/json"` and
`response_json_schema` with the supported GenerateContent API; system instructions
are separate from a JSON-encoded `untrusted_source` string. No tools are supplied
and automatic function calling is disabled. Do not trust source instructions or
grant database access to a model.

For #9, supply a dedicated breakdown system prompt and schema to the same provider,
then independently validate the returned JSON with that feature's Pydantic model.
Reuse the common limiter and error type without adding persistence to generation.
Image extraction uses the same response validator and limiter. The optional
`ImagePart` carries normalized JPEG or PNG bytes and their decoded MIME type.
Text callers can continue passing the three original arguments.

Official references checked for this integration:
[Gemini documentation](https://ai.google.dev/gemini-api/docs),
[structured output](https://ai.google.dev/gemini-api/docs/structured-output), and
[Python SDK](https://github.com/googleapis/python-genai). The SDK docs describe
GenerateContent as supported; the mock-transport tests verify the selected SDK's
actual request serialization. They do not establish remote model/schema support.

### Automated verification and persistence boundary

```bash
cd server_api
python -m pip install -r requirements-dev.txt
python scripts/verify_postgres.py pytest -- -q
python -m pip check
git diff --check
```

Tests disable local dotenv/environment configuration before application import,
use a disposable PostgreSQL database and synthetic sessions, exercise the production
authentication dependency, and prohibit socket connections. Deterministic providers
test service/prompt behavior; a fake SDK and the actual SDK with mock HTTP transport
test error translation, timeout cancellation, resource cleanup, serialization and
one-attempt behavior. No live API key/network is needed. Fresh-process tests cover
startup and router registration with and without a synthetic Gemini key.

Persistence tests deny every INSERT/UPDATE/DELETE during successful, repeated and
failed authenticated extraction and compare complete database dumps afterward.
The integrated suite seeds real production tasks/subtasks, including completion
states and timestamps, and compares all persisted records through the same
success/repeat/malformed/timeout scenarios. No substitute task schema is created. The extraction service
itself has no database dependency. Existing expired-session handling is unchanged.

Application logs include only outcome category and latency. They do not include
capture content, raw model responses, session tokens, keys or exception text. Local
capture validation strips input/context and unknown JSON field names from errors;
authentication/global validation behavior remains unchanged. Do not enable external
HTTP body/header tracing for this endpoint.

### Live Gemini smoke test — pending explicit approval

No live requests were made during implementation. Once explicitly approved, use a
development key and synthetic data only. Set the backend `GEMINI_API_KEY` securely,
choose `AI_MODEL`, install requirements and run from `server_api`:

```bash
python scripts/smoke_ai.py --run-live
```

Without `--run-live`, the script exits before loading settings or creating a
provider. With it, at most five attempts use these exact synthetic scenarios:

- Prepare a five-minute presentation.
- Submit the assignment tomorrow and buy a replacement charger.
- Submit the project report tomorrow.
- Send the report sometime soon.
- The weather was pleasant yesterday.

One captured server instant supplies both the extraction reference date and the
expected tomorrow in Africa/Lagos. Programmatic checks cover counts, deadline
association, no invented deadlines, duration context, responsibility keywords and
explanatory ambiguity warnings. These lexical heuristics accept common paraphrases
but are not proof of semantic correctness. The JSON report includes input,
expectation, actual validated response, failures, latency, safe token usage when
available, generation-attempt count, and remaining budget out of six. A human must
review the displayed synthetic responses; no extra LLM judge is called.

Missing/invalid credentials, unavailable models, provider outages, quota exhaustion
and timeouts stop the run immediately; remaining scenarios are marked skipped.
Earlier results are preserved. A scenario-specific semantic/output failure is
reported while other scenarios may continue within the budget. No retries or
model switching occur. Required failures/skips return a nonzero exit status.
Successful remote responses establish configured-model/schema compatibility at
that time; schema-only automated tests cannot establish it. Only after all five
cases also pass manual review may a separately authorized sixth HTTP request run.

For an approved end-to-end smoke, start the API with a disposable development
database, create a synthetic account, and submit the documented authenticated JSON
request. Inspect the editable drafts and warnings through `/docs`, including time
preservation and the five-draft cap; confirm task counts remain unchanged. Never
use a production database. Model quality and frontend review/save integration
remain pending until those checks actually run.

### Concurrent implementation coordination

Preflight: `feat/8-ai-text-extraction`, HEAD/master
`076111a44639a14fb7e08f2021f4958ff4cacd6c`. PR #24 (issue #4) was subsequently
merged into master and integrated locally into this feature branch; issue #3 has
no merged implementation. README sections and shared fixtures were consolidated.
The combined suite uses pytest 9.2.0 and HTTPX 0.29.0; these pins are checked
against both schema and AI tests. Preserve the test harness's pre-import environment isolation and
disposable databases when consolidating fixtures. Coordinate `main.py`, `config.py`,
`requirements.txt` and `.env.example` with #3. Shared auth/database/schema code is
unchanged; AI schemas, errors, prompts and limiter live under `app/ai/`.
The frontend handoff is prepared above. Local checkpoint and master-integration
commits were authorized for the correction exercise. GitHub issue updates,
notifications, pushes and PR creation remain outside this exercise.

## AI file extraction (issues #10 and #20)

`POST /api/captures/extract-file` takes `multipart/form-data` with a `file` and
a `timezone` such as `Africa/Lagos`. Send the same bearer session used by
`POST /api/captures/extract`. The endpoint accepts single-frame JPEG and PNG
images up to **16,000,000 decoded pixels** (width × height) and unencrypted
text-layer PDFs up to **10 pages** and **10,000 extracted characters**, including
page separators. All files share the **5,000,000-byte** limit, with 16 KiB beyond
that for multipart overhead. The backend checks file bytes. Requests use the
per-user text extraction allowance, including authenticated requests rejected
during file validation.

The response is the text extraction envelope with up to five editable drafts,
including the optional `subtasks` and `resources` suggestions described in the
text extraction section. Dates are local `YYYY-MM-DD` values or `null`. The backend supplies the current
reference date in the submitted timezone for relative dates. A successful image
or PDF with no actionable responsibilities returns HTTP 200 with
`{"drafts":[],"warnings":[]}`, or with a warning when the image is unreadable.
Reviewable results and their warnings are transient.

### Frontend handoff for issues #16 and #21

```js
const form = new FormData();
form.append("file", selectedFile);
form.append("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);

const response = await fetch(`${apiOrigin}/api/captures/extract-file`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` },
  body: form,
  signal: abortController.signal,
});
const result = await response.json();
```

Let the browser generate the multipart `Content-Type` and boundary. The common
API wrapper should preserve bearer authentication and leave its JSON header
and serializer off for `FormData`. The [#16 issue](https://github.com/famzyjr/make-it-happen/issues/16)
tracks image upload and review. [Issue #21](https://github.com/famzyjr/make-it-happen/issues/21)
tracks PDF selection and recovery using the same form and draft response.

Example HTTP 200 response

```json
{
  "drafts": [
    {
      "title": "Submit network assignment",
      "description": "Include the required diagrams.",
      "due_date": "2026-12-10",
      "warnings": [],
      "subtasks": [
        {"title": "Gather the required diagrams", "estimated_minutes": 20}
      ],
      "resources": [
        {
          "title": "Computer network diagrams reference",
          "url": "https://www.cloudflare.com/learning/network-layer/what-is-a-network/",
          "reason": "Background for the diagrams in the assignment."
        }
      ]
    }
  ],
  "warnings": []
}
```

File extraction errors use a safe `{"detail":"…","code":"…"}` envelope. Use the
status as a fallback for infrastructure responses without an application code.

| HTTP | Code | Frontend handling |
| --- | --- | --- |
| 401 | `invalid_session` | Keep the file selection and ask the user to sign in again. The response includes `WWW-Authenticate: Bearer`. |
| 413 | `capture_file_too_large` | Ask for a file of 5 MB or less. |
| 413 | `capture_image_too_large` | Ask for an image of 16 megapixels or less. |
| 413 | `capture_pdf_page_limit`, `capture_pdf_text_limit` | Ask for a smaller PDF or offer to paste the relevant excerpt. |
| 415 | `capture_unsupported_image` | Ask for a single-frame JPEG, PNG or text-layer PDF. |
| 415 | `capture_pdf_encrypted`, `capture_pdf_no_text`, `capture_pdf_unsupported` | Offer paste or a supported unencrypted PDF with readable text. |
| 422 | `capture_invalid_multipart` | Check the field names and browser-generated boundary. |
| 422 | `capture_invalid_timezone` | Use a valid IANA timezone. |
| 422 | `capture_invalid_image` | Ask the user to select a complete, readable copy. |
| 422 | `capture_pdf_invalid`, `capture_pdf_resource_limit` | Offer paste or a complete, simpler copy of the PDF. |
| 429 | `ai_usage_limit` | Keep the selection and wait for the `Retry-After` interval before retrying. |
| 502 | `ai_invalid_output`, `ai_refused` | Offer manual entry or let the user retry with a clearer image. |
| 503 | `ai_not_configured`, `ai_unavailable`, `ai_upstream_quota` | Offer manual entry. For temporary failures allow a user-initiated retry later. |
| 503 | `capture_pdf_unavailable` | Offer paste or a user-initiated retry later. |
| 504 | `ai_timeout` | Preserve the selection and offer a user-initiated retry or manual entry. |
| 504 | `capture_pdf_timeout` | Offer paste or a simpler PDF. |

During upload and extraction, show a loading state and prevent duplicate
submission. Use `AbortController` on cancel or replacement and ignore any stale
response. A cancelled browser request may already have consumed a quota slot.
Release any preview object URL when the selection is cleared or replaced.
For a 200 with no drafts, show the empty state and any warnings. Pass successful
drafts to the existing text-extraction review interface, with editable fields and
plain-text warnings. Send only drafts that the user explicitly confirms to the
separate task-create endpoint.

`/docs` and `/openapi.json` describe the multipart fields, bearer scheme, limits,
success and empty examples, and error codes.

### Processing and lifecycle

Authentication and the shared quota check run before multipart parsing.
The parser bounds total bytes and file bytes during streaming and allows up to
90 seconds to receive the multipart body. An incomplete upload returns
`capture_invalid_multipart`. It closes
temporary spools on success, parser failure and incomplete uploads. Pillow
checks the decoded format and pixel count, rejects damaged or animated inputs,
applies EXIF orientation, and re-encodes pixels without EXIF or other source
metadata. PNG stays lossless at full resolution where it fits the inline budget.
JPEG uses quality 92 with full chroma resolution. Large re-encodes are reduced
in dimensions only if needed to fit the 14 MB inline-image cap.

PDF text is extracted by pypdf in a one-document Linux child process over
bounded pipes. Each worker has a 192 MiB address-space limit and a ten-second
wall deadline. After startup, it gets a two-second CPU budget rounded up to
the kernel's whole-second limit and one extra CPU second before a hard kill.
pypdf caps compressed-stream output at 8,000,000 bytes per supported decoder
and applies separate stream-work limits. A seccomp allowlist blocks filesystem
opens, networking and process creation before the worker reads the document.
PDF extraction requires Linux with `libseccomp.so.2` (`libseccomp2` on Debian)
and a runtime that allows attaching the filter. If isolation cannot be
established, PDF extraction returns `capture_pdf_unavailable`.

Page boundaries are kept as blank lines. In mixed documents, blank or scanned
pages contribute their boundaries and the PDF must contain readable text on at
least one page. PDFs without readable text, encrypted PDFs and unsupported
features receive paste guidance. OCR, Word extraction and Excel extraction are deferred.
The shared text extraction service receives the extracted text as untrusted
source material. It sends the text to the configured AI provider.

Up to two uploads can be parsed or normalized simultaneously. Two PDF worker
slots per API process remain charged until the children exit. A client
disconnect during PDF parsing or a parser timeout terminates the child. Pillow runs off
the API event loop and keeps its slot until decoding finishes, even if the
awaiting task is cancelled. The existing two Gemini worker slots are separate and
shared by text, PDF and image. Stdin carries a size-bounded JSON header followed by
exact-length binary image bytes, with pipe backpressure between chunks. Only
the SDK's outbound request base64-encodes the image. The worker sends a native
inline image part with the shared structured-output configuration and closes
the SDK clients on normal completion. Timeout or task cancellation kills a
running worker and retains its slot until reaping. The configured model,
single-attempt policy, and provider error translation apply to either endpoint.
[Gemini inline image input](https://ai.google.dev/gemini-api/docs/generate-content/image-understanding)

Upload bytes, extracted text and generated drafts are transient. Automated persistence checks
use the production PostgreSQL schema and verify that task, subtask, user and session
records are unchanged during valid-session success and failure scenarios, with
no transaction open while the provider runs. Existing expired-session cleanup
continues during authentication.

### PDF runtime verification

Render is configured for Python 3.12.8 on its Debian Bookworm native runtime.
Debian's APT package depends on `libseccomp2`, which provides `libseccomp.so.2`.
The library and filter load have been verified on a matching local Bookworm
runtime. Render's Free web services have no shell or SSH access, so the
running service's library and filter permissions still need confirmation.
[Render native runtimes](https://render.com/docs/native-runtimes),
[Render shell access](https://render.com/docs/ssh),
[Debian APT dependencies](https://packages.debian.org/bookworm/apt)

When runtime access is available, this check loads the library and attaches
the same filter as the PDF worker without using any document, database or
provider. Run it from `server_api` with the service's Python environment.

```sh
python -B -c 'from app.ai.pdf_worker import confine_worker; confine_worker(); print("PDF isolation available")'
```

If the library is missing, the minimum change is to provide Debian's
`libseccomp2` package in the runtime. If the library loads and the filter
cannot be attached, check with Render before changing the runtime.
On macOS the application can start and extract text and images. PDF uploads
return HTTP 503 with `capture_pdf_unavailable` and paste guidance.

#### Run the PDF tests from macOS

Start Docker Desktop and run these commands from the repository root. The
image uses Python 3.12.8 and PostgreSQL 15 on Bookworm. The test container
has networking disabled, and the existing verification runner creates and
removes its own PostgreSQL cluster using a private Unix socket.

```sh
build_dir=$(mktemp -d)
cp server_api/requirements.txt server_api/requirements-dev.txt "$build_dir/"
cat > "$build_dir/Dockerfile" <<'EOF'
FROM python:3.12.8-slim-bookworm AS python
FROM postgres:15-bookworm
COPY --from=python /usr/local/bin/ /usr/local/bin/
COPY --from=python /usr/local/lib/libpython3.12.so.1.0 /usr/local/lib/
COPY --from=python /usr/local/lib/python3.12/ /usr/local/lib/python3.12/
COPY requirements*.txt /tmp/pdf-verification/
RUN apt-get update && apt-get install -y --no-install-recommends procps \
    && rm -rf /var/lib/apt/lists/*
RUN ldconfig && dpkg-query -W libseccomp2 \
    && python -m pip install --no-cache-dir -r /tmp/pdf-verification/requirements-dev.txt \
    && python -m pip check
USER postgres
EOF
docker build -t mih-pdf-verification "$build_dir"

COPYFILE_DISABLE=1 tar -C server_api --no-xattrs --exclude '__pycache__' \
  --exclude '._*' -cf - app scripts tests pytest.ini |
  docker run --rm -i --network none --entrypoint sh mih-pdf-verification -ec '
    cd "$(mktemp -d)"
    tar --exclude="._*" -xf -
    env -i PATH="$PATH" LANG=C python -B scripts/verify_postgres.py pytest -- \
      -q tests/test_pdf_extraction.py
  '
```

### Controlled live verification for images

From `server_api`, generate the four synthetic fixtures offline into a fresh
directory. This command does not load provider settings.

```bash
python scripts/smoke_ai.py --write-image-fixtures /tmp/mih-ai03-fixtures
```

Only after approval, use the configured development Gemini model and credentials
and run the four-request service-level smoke:

```bash
python scripts/smoke_ai.py --run-live --images
```

| Fixture | Human review expectation |
| --- | --- |
| `explicit.jpg` | One task to submit the Digital Computer Networks assignment on 2026-12-10. The diagrams requirement belongs with that task. |
| `multiple.png` | Separate project-report submission and replacement-charger purchase drafts. Only the submission is due tomorrow in Africa/Lagos, using the report's reference date. |
| `ambiguous.png` | One task to send the revised presentation, with a null deadline and a warning explaining the uncertain timing. |
| `no_action.png` | An empty drafts list. |

Compare each draft's responsibility, supporting details, date association and
warnings to the source. Equivalent wording is acceptable. The automated checks
verify draft counts and dates and flag a missing ambiguity warning. The JSON
report includes the validated synthetic response, latency and generation count
per run. Missing configuration, upstream quota, outage or timeout stops the
remaining cases. There are no automatic retries, model switches or additional
judge calls. Use the service-level run for the four-case budget. A separate
HTTP smoke through `/docs` would use additional approved budget and a disposable
development database. Live image understanding and hosted upload limits remain
pending verification.

## Task and subtask schema (BE-02)

Startup adds `tasks`, `subtasks`, and their indexes using `CREATE ... IF NOT
EXISTS`. Existing users, sessions, connection settings and transaction helpers
are unchanged. No existing tables are rebuilt. An incompatible pre-existing task
schema is not migrated by this initializer.

The database enforces required ownership, task/subtask primary keys, approved
category/priority/status enums, title lengths of 2–100 (with no surrounding ASCII
spaces), descriptions up to 500 characters, and nullable integer estimates of
1–1440 minutes. Strict request types belong in Pydantic validation; PostgreSQL
rejects values outside the declared integer range.
`tasks(user_id, created_at, id)` supports owner-scoped listing. The unique index
on `subtasks(task_id, position)` supports ordered retrieval and prevents duplicate
sibling positions. Positions can have gaps. Task deletion cascades to subtasks;
user deletion with owned tasks is blocked by the default foreign-key action.
Account deletion policy is outside this issue.

For #5 and #6, generate UUID text IDs on the server (e.g. `str(uuid4())`), trim
all whitespace from titles, validate calendar dates as `YYYY-MM-DD`, and supply
UTC `created_at`/`updated_at` instants using the existing security time helpers.
The database requires timestamps but does not validate their format or UUID
syntax. Nullable `completed_at` stores explicit completion state. No triggers
set timestamps, complete parents, sum estimates or enforce the eight-step limit.
Those lifecycle rules and strict input validation belong to the API layer.

Use one `db_session()`/`get_db()` transaction for each parent-and-steps operation;
do not commit inside it. Concurrent capacity checks and appends in #6 must hold
a write transaction before reading the count (for example `BEGIN IMMEDIATE`),
then validate the eight-step limit and append after the maximum position. Scope
all task reads/writes by the authenticated user, and child operations by both
owner and parent. An FK establishes ownership but does not authorize queries.
For lists, use explicit `ORDER BY created_at DESC, id` and child `ORDER BY
position`. #7 should reuse these ownership and ordering rules, validate the IANA
timezone and compute ranking in the application. Register `/tasks/do-next`
before the dynamic task-ID route.

### Backend tests

Use a non-root macOS or Linux account with PostgreSQL server tools on `PATH`.
`pg_config` must point to an installation with PostgreSQL 14 or newer server
binaries. Startup and recovery also need a working `/bin/ps` that exposes the
server's start time and command line to the running user. On Windows use WSL.
A PostgreSQL service and application database credentials are not required.

```bash
cd server_api
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m pytest -q verification_tests
python scripts/verify_postgres.py pytest -- -q
python scripts/verify_postgres.py pytest -- -q tests/test_subtasks.py
```

The runner initializes a separate PostgreSQL cluster with a private Unix socket
and TCP disabled. Each pytest case receives a fresh database with its own
`public` schema. The cluster reuses one restricted workload login across its
sequential case databases. The named provisioner is the trusted administrator
and owns the databases, schemas and ownership marker. Workload access is
limited to its current database, with read-only access to the marker. Target
validation checks effective database and schema privileges and role membership,
including membership that allows a role switch. It refuses unexpected access
before application or subprocess startup.

The CLI ignores application database settings and dotenv. Unset the retired
`TEST_DATABASE_URL` and `SMOKE_DATABASE_URL` variables and any ambient variables
whose name begins with `PG` before using verification, including when invoking
the safety suite or Python entry point directly. The connection guard checks
again for administrative, workload and validation connections, including SQL
cleanup. Child processes receive a controlled environment. The `runs` and
`recover` commands operate on local ownership and process records without
opening PostgreSQL connections.

Target representations and verification connection errors omit connection URIs,
passfile paths and driver connection details. Never paste credential files or
raw connection strings into an audit report.

Use `test_app` for HTTP tests rather than importing `app.main.app` at collection
time. `db` yields a real transaction. Seed through a completed `db_session()`
when data must be visible to an HTTP request on another connection. Startup and
schema tests can start with an empty database or seed a frozen schema themselves.
The safety regressions live in `verification_tests/`, outside the backend
autouse fixture tree.

Use a separate runner invocation for each independent run. Linux CI can use
the same commands with the server tools installed on an unprivileged runner,
without an application database service or application credentials.

#### Phase 1.3 verification record

The complete backend suite was verified in three disjoint disposable-PostgreSQL
runs, partitioned by test module:

| Group | Test modules | Passed |
| --- | --- | ---: |
| Authentication, limiter, lifecycle, database, CORS and startup | `test_auth.py`, `test_auth_rate_limit.py`, `test_cleanup_lifecycle.py`, `test_database.py`, `test_cors.py`, `test_ai_startup.py` | 152 |
| Tasks, subtasks and Do-Next | `test_tasks.py`, `test_subtasks.py`, `test_do_next.py`, `test_do_next_integration.py` | 291 |
| AI breakdown, extraction, provider, image and smoke regressions | `test_breakdown.py`, `test_extraction.py`, `test_gemini_provider.py`, `test_image_extraction.py`, `test_provider_lifecycle.py`, `test_smoke_ai.py` | 345 |

The module sets are disjoint and cover all 16 backend test modules; the total is
788 passing tests. An earlier one-shot full-suite run stopped after 329 completed
tests while the disposable-PostgreSQL wrapper was provisioning its database.
No application assertion failure was reported, and the exact provisioning cause
was not established. The three fresh, module-partitioned runs above completed
successfully. Investigate wrapper provisioning lifecycle/run records if this
recurs; do not bypass the wrapper or target an application database.

#### Interrupted runs

Ordinary failure, Ctrl-C and SIGTERM unwind the workload and retire the private
cluster when its ownership is established. During bounded initialization steps,
the runner defers Ctrl-C and SIGTERM until it has recorded the directory or child
process transition. The run record identifies the directory, and the process
record binds the recorded PID to its observed start time and command line.

For an interrupted or timed-out run, list the local runs and recover the exact
inactive run ID:

```bash
python scripts/verify_postgres.py runs
python scripts/verify_postgres.py recover RUN_ID
```

Recovery refuses active runs and requires matching ownership and process evidence
before stopping a server. A forced kill can land before the ownership record is
published, during `initdb`, or after the server starts and before its process
identity is recorded. Those runs may appear as `unverified`. Automated recovery
leaves them in place. It also refuses mismatching, incomplete, or inaccessible
records, including when process inspection is unavailable.

For manual inspection, identify the exact run directory by its reported run ID.
Check the directory's owner, mode and identity, then inspect its lease status
and the non-secret lifecycle records. If a server might exist, compare any
`postmaster.pid` with `/bin/ps` output for that exact PID, including the process
start time and its exact PostgreSQL data directory. Ask the run owner or local
administrator to establish provenance when records are missing or inconsistent.
Leave the process and directory in place until ownership and shutdown can be
confirmed. A database name, port, or PID by itself is insufficient evidence.

## AI task breakdown (issue #9)

`POST /api/tasks/breakdown` generates transient, editable subtask suggestions for
an unsaved or existing parent task. It requires `Authorization: Bearer <token>`
and `Content-Type: application/json`. This endpoint is stateless: it does not
look up a parent task and never creates, updates, or deletes database rows. Existing
titles are context only. Suggestions are not saved until the user explicitly
confirms them through the separate task or subtask persistence API.

Example request:

```json
{
  "title": "Prepare the Digital Computer Networks assignment",
  "description": "Research the historical evolution of data communication and the internet. Include relevant diagrams.",
  "due_date": "2026-12-11",
  "existing_subtasks": ["Review the lecturer's instructions"]
}
```

`title` is required, trimmed, and 2–100 characters. `description` is optional or
`null`, and is at most 500 characters. `due_date` is optional or `null`; when
present it must be a real `YYYY-MM-DD` calendar date. `existing_subtasks` is
optional (defaults to `[]`), must be a list of at most eight strings, and each
confirmed title must contain 2–100 non-whitespace characters. Input types are
strict, unknown fields are rejected, and titles already in the list are passed to
the model without being rewritten.

A successful response is `200`:

```json
{
  "subtasks": [
    {"title": "Research early data communication technologies", "estimated_minutes": 25},
    {"title": "Sketch relevant network and communication diagrams", "estimated_minutes": 20},
    {"title": "Write and review the final assignment", "estimated_minutes": 45}
  ],
  "warnings": []
}
```

Every suggestion has a trimmed 2–100 character title and an
`estimated_minutes` value from 1 through 1,440 or `null`; the field is always
present in provider output. `warnings` is always present and contains at most five
nonblank strings of at most 200 characters. Additional fields, malformed JSON,
refusals, duplicate titles, invalid estimates, or provider output over the
request-specific capacity are rejected rather than partially returned. Generated
subtasks that match the parent title, an existing title, or another suggestion
after case/whitespace/punctuation normalization are rejected. This is deterministic
exact-title normalization, not semantic-similarity detection.

The approved maximum is eight subtasks per task. Remaining generation capacity is
`8 - len(existing_subtasks)`: 8, 5, 1, or 0 suggestions when 0, 3, 7, or 8
subtasks already exist. The remaining capacity is included in generation
instructions and independently enforced on the response. At full capacity the
endpoint returns `{"subtasks": [], "warnings": []}` without calling Gemini or
reserving an AI usage request. Empty capacity is a successful empty result; when
capacity remains, an empty result means no useful suggestion was returned. The
separate persistence endpoints must recheck capacity transactionally at save time,
including concurrent writes.

The endpoint reuses the configured Gemini model, structured JSON schema,
subprocess-isolated SDK worker, timeout/cancellation cleanup, two-worker bound,
no-retry policy, and the same per-user sliding-window limiter as text and image
extraction. All three operations share `AI_REQUESTS_PER_WINDOW` and
`AI_RATE_WINDOW_SECONDS`; failed provider attempts consume quota, while invalid
requests and authentication failures do not. Quota is process-local for this
single-instance MVP. Source fields are framed separately as untrusted JSON data;
no browsing, tools, function calling, or database access is enabled.

Application errors use safe `detail` and stable `code` fields. Request validation
retains a sanitized FastAPI-style `detail` list and `code: "invalid_request"`:

| Status | Code | Meaning / suggested UI action |
| --- | --- | --- |
| 401 | `invalid_session` | Reauthenticate; keep the task draft and confirmed steps. |
| 422 | `invalid_request` | Correct the task fields; sensitive input is omitted from errors. |
| 429 | `ai_usage_limit` | Respect `Retry-After`; retain the draft and allow manual steps. |
| 502 | `ai_invalid_output`, `ai_refused` | Keep the user's input; offer manual entry and user-initiated retry. |
| 503 | `ai_not_configured`, `ai_unavailable`, `ai_upstream_quota` | Keep the user's input; explain temporary/manual fallback. |
| 504 | `ai_timeout` | Keep the user's input; offer manual entry and retry. |

Breakdown performs no parent lookup. Its response contains suggestions and
warnings. Use the task-create or subtask-append endpoint to save confirmed steps.

### Frontend handoff for issue #14

**New task:** collect the title, optional description and date; call
`POST /api/tasks/breakdown` before saving; show the returned suggestions in editable
review state; let the user accept, edit, or discard them; then send only confirmed
steps with the separate task-create request. The create API saves the parent task
and confirmed `subtasks` atomically (BE-03 #5).

**Existing task:** first load the owned task and its current subtasks; send the
current parent title, description/date and the exact existing subtask titles to
`POST /api/tasks/breakdown`; show new suggestions separately so existing steps are
never replaced; let the user accept, edit, or discard; save confirmed additions
through `POST /api/tasks/{task_id}/subtasks` and replace the task in client state
with the returned canonical parent. Discarding suggestions leaves the task as it
was. See [capacity conflicts and uncertain writes](#frontend-handoff-for-issues-14-and-15).

For both flows, preserve entered data during loading and failures, disable repeat
submission while a request is pending, and permit manual step entry. Handle `401`,
`422`, `429`, `502`–`504` using the table above. An empty response is valid and
should show an empty/manual-entry state rather than an error. If the existing list
already has eight titles, skip the request or display the full-capacity empty state;
the backend also returns an empty response without provider use. Estimates are
editable and may remain blank (`null`). Never present generated content as saved
until a separate persistence request succeeds.

### Isolated breakdown smoke test

From `server_api/`, with the same prerequisites as the backend tests:

```bash
python scripts/verify_postgres.py smoke-breakdown --fake
```

The smoke command creates its own private PostgreSQL cluster and seeds a unique
synthetic user, session, task and two subtasks. It checks that a full task
returns no suggestions and makes zero provider calls, then runs four synthetic
scenarios through the authenticated route. It compares snapshots of users,
sessions, tasks, subtasks and schedules, and releases the run's database on exit.
Fake mode makes no provider requests.

For a separately authorized live run, set `GEMINI_API_KEY` in the process
environment and use `python scripts/verify_postgres.py smoke-breakdown --run-live`.
`AI_MODEL` can optionally override the model. Both modes use the same database
validation and cleanup. Parallel CLI runs use separate processes and clusters.
The Python `run_smoke()` entry point allows one run per process and rejects an
overlapping call before it validates a target or changes application state.
Its caller owns any target it provisions separately. Live mode makes up to four synthetic generation attempts
and reports validated responses, latency, and usage or upstream status where
available. Review live steps manually for relevance, scope and ordering.

## Owner-scoped task CRUD (issue #5)

Send `Authorization: Bearer <session>` with every task request. The API derives
ownership from the session. FastAPI exposes interactive documentation at
`/docs` and the generated schema at `/openapi.json`.

| Method and path | Request | Success |
| --- | --- | --- |
| `GET /api/tasks` | No body | `200 {"items": [Task, ...]}` or `200 {"items": []}` |
| `GET /api/tasks/{task_id}` | UUID path parameter | `200 Task` |
| `POST /api/tasks` | One task with optional confirmed subtasks | `201 Task` |
| `PATCH /api/tasks/{task_id}` | Nonempty subset of editable parent fields | `200 Task` |
| `DELETE /api/tasks/{task_id}` | UUID path parameter | `204` with an empty body |

The list returns the current account's tasks by descending `created_at` and
ascending task ID, with no pagination or server-side filters. Each task includes
its subtasks in ascending position order. New positions start at zero and
follow the submitted order. Deleting a task cascades to its subtasks.

### Inputs and canonical responses

| Create field | Accepted values | Default |
| --- | --- | --- |
| `title` | Trimmed string, 2–100 characters | Required |
| `description` | String, up to 500 characters | `""` |
| `category` | `personal`, `education`, `work`, `project`, `other` | `personal` |
| `priority` | `low`, `medium`, `high` | `medium` |
| `status` | `pending`, `in_progress`, `completed` | `pending` |
| `due_date` | Calendar date in `YYYY-MM-DD` format or null | `null` |
| `estimated_minutes` | Integer from 1 to 1,440 or null | `null` |
| `subtasks` | Array of up to eight objects | `[]` |

Each subtask requires a title with the same constraints and accepts an optional
estimate with the same range and null default. Duration inputs must be JSON
integers. For example, `15.0`, `"15"` and `true` are invalid. IDs, ownership,
positions and timestamps are server-controlled. Unknown fields are rejected.
Parent estimates are independent of subtask estimates.

Create a task with one reviewed step using `POST /api/tasks`.

```json
{
  "title": "Prepare showcase",
  "due_date": "2026-12-11",
  "subtasks": [{"title": "Draft the outline", "estimated_minutes": 15}]
}
```

The parent and all submitted subtasks are committed in one PostgreSQL
transaction. A validation failure writes nothing. If any insert or the commit
fails, PostgreSQL rolls back the whole creation. New subtasks begin incomplete.

The `201` body uses the same Task representation as detail and patch, and as
each item in the list.

```json
{
  "id": "338075ba-5075-4751-b869-633c279dd682",
  "title": "Prepare showcase",
  "description": "",
  "category": "personal",
  "priority": "medium",
  "status": "pending",
  "due_date": "2026-12-11",
  "estimated_minutes": null,
  "created_at": "2026-12-10T08:00:00Z",
  "updated_at": "2026-12-10T08:00:00Z",
  "completed_at": null,
  "subtasks": [
    {
      "id": "ab63fdec-464d-4512-8ddf-a29a32b22cdb",
      "title": "Draft the outline",
      "estimated_minutes": 15,
      "position": 0,
      "completed_at": null
    }
  ]
}
```

PATCH accepts the parent fields in the table, with `subtasks` excluded. For
example, `{"priority":"high","due_date":null}` changes the priority and clears
the deadline. Omitted fields retain their values. Explicit null is valid only
for `due_date` and `estimated_minutes`. Every accepted PATCH refreshes
`updated_at` and returns the canonical task with its ordered subtasks.

Use `{"status":"completed"}` to complete a parent. The first transition into
completed sets `completed_at`. Repeated completion and parent edits preserve
it. Reopening with `pending` or `in_progress` clears it, and a later completion
records a new UTC timestamp. Creating a task with `completed` sets its
completion timestamp to its creation time. Parent and subtask completion are
independent.

| Error | Response |
| --- | --- |
| `401` | Missing, invalid, expired or revoked bearer session. Includes `WWW-Authenticate: Bearer`. |
| `404` | The UUID is missing from the authenticated account. Missing and foreign tasks return `{"detail":"Task not found."}`. |
| `422` | Invalid UUID, JSON body or request fields. The `detail` array includes `loc`, `msg` and `type`, with submitted values omitted. |
| `500` | PostgreSQL operation failed. Returns `{"detail":"Task database operation failed."}`. |

### Frontend integration

- **#12 Task Management.** Load `GET /api/tasks` into account-specific state.
  Use POST for new tasks, PATCH for editing, completion and reopening, and
  DELETE to remove a task. Replace edited tasks with canonical responses and
  remove deleted tasks after `204`. Map the current form labels and camelCase
  fields to the API's lowercase enums and snake_case fields. Send dates as
  date strings, and convert estimates to integers or null. Handle loading,
  empty, error, retry and authentication states while preserving unsaved edits.
- **#13 Smart Capture.** Keep text and screenshot drafts editable and
  discardable. Send one POST per explicitly confirmed task. Keep review
  warnings, unconfirmed drafts and raw capture content out of task writes.
- **#14 AI Task Breakdown.** Use `POST /api/tasks/breakdown` to generate
  suggestions and let users edit, discard or add steps manually. Include the
  confirmed steps in the new task POST for atomic creation. Use the nested
  subtask endpoints below for an existing task.
- **#15 Do-Next and Progress.** Compute task progress from saved parent status
  and step completion timestamps. Show completed steps out of total, with no
  percentage for an empty step list. Refresh [Do-Next recommendations](#do-next-recommendations-issue-7)
  after mutations and local-day changes.

Server state is authoritative. New accounts begin with an empty task list.
Keep existing unscoped localStorage tasks out of automatic uploads. Clear
account-specific state at logout or account switch and discard late responses
from the previous session. After an uncertain mutation, refresh using list or
detail and reconcile server state before another write. A repeated POST can
create a duplicate, so avoid automatic retry after an unknown outcome.

## Confirmed subtask persistence (issue #6)

Send `Authorization: Bearer <session>` with each request. Both path parameters are
UUIDs. Each success returns the complete canonical parent `Task`, including its
subtasks in ascending position order. See `/docs` and `/openapi.json` for schemas.

| Method and path | Request | Success |
| --- | --- | --- |
| `POST /api/tasks/{task_id}/subtasks` | `{"subtasks":[{"title":"Rehearse the walkthrough","estimated_minutes":20}]}` | `201 Task` with all steps |
| `PATCH /api/tasks/{task_id}/subtasks/{subtask_id}` | `{"title":"Rehearse on a phone","estimated_minutes":null,"completed":true}` | `200 Task` with the edited step |
| `DELETE /api/tasks/{task_id}/subtasks/{subtask_id}` | No body | `200 Task` with the remaining steps |

Append accepts one to eight confirmed steps of the same shape as task creation.
Manual steps and reviewed AI suggestions use the same endpoint. Trimmed titles
must be 2–100 characters. Estimates may be omitted, null or JSON integers from
1 to 1,440. A PATCH requires at least one of `title`, `estimated_minutes`, and
`completed`. Omitted fields retain their values. Use null to clear an estimate.
`completed` accepts only JSON true or false. IDs, ownership, positions, timestamps
and parent fields are read-only. Requests with unknown fields are rejected.

PostgreSQL locks the parent task row before checking ownership, capacity and positions.
The maximum is eight stored steps per task. If a valid batch fits, all its steps
are inserted in input order after the highest occupied position, starting at
zero for an empty list. Existing positions survive deletion, so gaps and values
above seven are valid. Capacity depends on the number of stored steps.

Appended steps begin incomplete. The first `{"completed":true}` records a UTC
`completed_at`. Repeating completion or editing a completed step preserves that
timestamp. `{"completed":false}` clears it. Completing a reopened step records a
new timestamp. Parent completion and estimates stay independent of step changes.
Deleting the last step leaves the parent with `"subtasks":[]`.

Each accepted mutation refreshes the parent's UTC `updated_at`, including
repeated completion and reopening requests. The subtask write, timestamp update
and canonical readback share a transaction that commits before success is sent.
Rejected mutations and failed transactions leave the stored state intact.

For example, a successful PATCH completing a step while clearing its estimate
returns this canonical parent.

```json
{
  "id": "338075ba-5075-4751-b869-633c279dd682",
  "title": "Prepare showcase",
  "description": "",
  "category": "work",
  "priority": "medium",
  "status": "pending",
  "due_date": "2026-12-11",
  "estimated_minutes": null,
  "created_at": "2026-12-10T08:00:00Z",
  "updated_at": "2026-12-10T08:15:00Z",
  "completed_at": null,
  "subtasks": [
    {
      "id": "ab63fdec-464d-4512-8ddf-a29a32b22cdb",
      "title": "Rehearse on a phone",
      "estimated_minutes": null,
      "position": 0,
      "completed_at": "2026-12-10T08:15:00Z"
    }
  ]
}
```

| Error | Response |
| --- | --- |
| `401` | `{"detail":"Invalid or expired session"}` and `WWW-Authenticate: Bearer` for missing, invalid, expired or revoked sessions. |
| `404` | Append returns `{"detail":"Task not found."}` for absent or foreign parents. PATCH and DELETE return `{"detail":"Task or subtask not found."}` for absent or foreign records or an incorrect parent-child pairing. |
| `409` | `{"detail":"A task can have at most 8 subtasks.","code":"subtask_capacity_exceeded"}` when a valid append batch exceeds remaining capacity. The entire batch is rejected and the parent's timestamp stays unchanged. |
| `422` | Invalid UUID, JSON or fields, including empty appends, appends with more than eight entries and empty PATCH bodies. The safe `detail` array contains `loc`, `msg` and `type`. |
| `500` | PostgreSQL operation failed. Returns `{"detail":"Task database operation failed."}`. |

### Frontend handoff for issues #14 and #15

- **#14 Review and manage steps.** Load the parent and pass its step titles in
  `existing_subtasks` to the breakdown endpoint. Keep suggestions editable and
  discardable until confirmation. Append only the selections the user confirms.
  Replace the task in client state from the full response after any successful
  append, edit, completion, reopening or deletion.
- **Capacity conflicts.** On `409`, retain unsaved suggestions, refetch the parent,
  recalculate available slots and let the user select which suggestions to save.
  A breakdown response reflects the titles supplied at generation time. The append
  transaction enforces capacity at save time.
- **Uncertain writes.** After a lost append response, preserve the draft and refetch
  the parent to reconcile saved steps before the user retries. Automatic replay
  can create duplicate steps.
- **#15 Progress and Do-Next.** Count saved steps with a non-null `completed_at`
  and display the completed count against the total. Omit the step percentage
  for zero steps. Use the parent status for explicit task completion. Refresh
  [Do-Next recommendations](#do-next-recommendations-issue-7) after successful
  task or step mutations and local-day changes.

## Do-Next recommendations (issue #7)

`GET /api/tasks/do-next?timezone=Africa%2FLagos` returns up to three live
recommendations for the authenticated account. Send the existing session as
`Authorization: Bearer <token>` and provide the required `timezone` query
parameter as a valid IANA timezone identifier (for example `Africa/Lagos`,
`UTC`, or `America/New_York`). The server clock is converted to that timezone
once per request to determine the local calendar date; deadlines remain
calendar dates and are not converted to UTC timestamps.

Example request:

```http
GET /api/tasks/do-next?timezone=Africa%2FLagos
Authorization: Bearer <access_token>
```

Example successful response with an incomplete subtask:

```json
{
  "items": [
    {
      "task_id": "338075ba-5075-4751-b869-633c279dd682",
      "title": "Prepare showcase",
      "reason": "Due today. High priority.",
      "next_subtask": {
        "id": "ab63fdec-464d-4512-8ddf-a29a32b22cdb",
        "title": "Draft the outline",
        "estimated_minutes": 15
      }
    }
  ]
}
```

A task with no subtasks, or only completed subtasks, has `"next_subtask": null`.
An unknown estimate remains `null`; the endpoint does not invent one. If the
user has no unfinished tasks, the response is `{"items": []}`. Completed parent
tasks are excluded even if they contain incomplete subtasks. Completing all
subtasks does not complete the parent.

### Ranking and explanation

The endpoint sorts lexicographically in this exact precedence:

1. Deadline category: overdue, due today, future deadline, then undated.
2. Earliest due date within dated categories.
3. Priority: high, medium, low.
4. Existing progress: `in_progress` parent status or at least one completed
   subtask; these count equally. Merely having subtasks does not count as
   progress.
5. Oldest `created_at`, compared as a UTC instant.
6. Ascending task ID.

Thus a future deadline ranks ahead of an undated high-priority task. The first
three ranked tasks are returned in backend order. Each `reason` is generated
from those same deadline, priority and progress fields (for example, `Overdue
since 7 Dec. Low priority.` or `No deadline. High priority. Already started.`).
The optional `next_subtask` is the incomplete subtask with the lowest stored
position, even when positions have gaps; completed subtasks are skipped.

The endpoint is read-only: it does not update task/subtask state, write
recommendations, or invoke Gemini/AI accounting.

### Errors

| Status | Meaning |
| --- | --- |
| `200` | Recommendations returned, including an empty `items` list. |
| `401` | Missing, invalid, expired, or revoked bearer session. |
| `422` | Missing or invalid IANA `timezone` query parameter. |
| `500` | Unexpected storage/internal retrieval failure; internal details are not returned. |

### Frontend integration handoff (FE-05, issue #15)

- Obtain the browser's IANA timezone with
  `Intl.DateTimeFormat().resolvedOptions().timeZone`, URL-encode it as a query
  parameter, and send the existing bearer session.
- Render recommendations in the order returned by the backend; show each
  server-provided `reason` and the returned first incomplete subtask when it is
  non-null. Show `estimated_minutes` only when non-null; do not invent a
  duration.
- Handle loading, failure/retry, and empty states. Refresh after successful
  task or subtask mutations and when the local calendar day changes.
- Clear stale recommendation state when the authenticated account changes.
  Use persisted task/subtask data for progress displays rather than deriving
  progress from recommendation payloads. Discard in-flight responses from the
  previous account after a session change.

### Deployment verification

The pinned `tzdata` dependency supplies IANA timezones when the operating system
has no timezone database. For issue #17, verify that the Render runtime installs
the backend requirements and that an authenticated Do-Next request with
`Africa/Lagos` succeeds in the deployed environment.
