# Make It Happen — API

The FastAPI backend for Make It Happen. It handles account registration, login,
session validation, and logout for the React frontend.

## Stack

- FastAPI
- Pydantic v2 / pydantic-settings
- SQLite (Python standard library `sqlite3`)
- Uvicorn

Authentication uses opaque bearer tokens. Passwords are hashed with
PBKDF2-HMAC-SHA256, and only SHA-256 digests of session tokens are stored.

## Prerequisites

- Python 3.11 or newer
- pip

## Getting started

### Windows

```bat
cd server_api
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --port 8000
```

### macOS / Linux

```bash
cd server_api
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

Open:

- API root: `http://localhost:8000`
- Health check: `http://localhost:8000/health`
- Interactive docs: `http://localhost:8000/docs`
- OpenAPI schema: `http://localhost:8000/openapi.json`

The SQLite database and its tables are created automatically on startup.

## Environment variables

Create `server_api/.env` from `server_api/.env.example`:

```env
APP_NAME=server_api
ENVIRONMENT=development
CORS_ORIGINS=http://localhost:5173
DATABASE_PATH=data/app.db
SESSION_EXPIRE_DAYS=7
```

| Variable | Default | Description |
| --- | --- | --- |
| `APP_NAME` | `server_api` | Name shown in the API docs |
| `ENVIRONMENT` | `development` | Environment label returned by `/health` |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated allowed frontend origins |
| `DATABASE_PATH` | `data/app.db` | SQLite file; relative paths resolve from `server_api/` |
| `SESSION_EXPIRE_DAYS` | `7` | Login session lifetime in days |

Use a comma-separated list for multiple origins:

```env
CORS_ORIGINS=http://localhost:5173,https://your-frontend.com
```

## API endpoints

All auth routes are prefixed with `/api`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | No | Service name and status |
| `GET` | `/health` | No | Health check |
| `POST` | `/api/auth/register` | No | Create an account and start a session |
| `POST` | `/api/auth/login` | No | Sign in and start a session |
| `GET` | `/api/auth/me` | Bearer | Return the current user |
| `POST` | `/api/auth/logout` | Bearer | Revoke the current session |

### Register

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

Response `200` uses the same shape as register.

### Current user

```http
GET /api/auth/me
Authorization: Bearer <access_token>
```

### Logout

```http
POST /api/auth/logout
Authorization: Bearer <access_token>
```

Returns `204 No Content`. The token is invalid immediately afterward.

### Errors

| Status | Meaning |
| --- | --- |
| `401` | Missing, invalid, or expired session; wrong login credentials |
| `409` | Email already registered |
| `422` | Request validation failed (name, email, or password rules) |

Password rules match the frontend: at least 8 characters, one uppercase letter,
and one number.

## Database

SQLite stores two tables in `data/app.db`:

```text
users
  id, name, email (unique), password_hash, created_at

sessions
  token_hash (primary key), user_id, created_at, expires_at
```

`token_hash` is the SHA-256 digest of the bearer token. Expired sessions are
rejected by `/api/auth/me` and removed when encountered. Deleting the database
file resets all accounts.

## Project structure

```text
server_api/
├── app/
│   ├── routers/
│   │   ├── __init__.py
│   │   └── auth.py          # Register, login, me, logout
│   ├── __init__.py
│   ├── config.py            # Environment settings
│   ├── database.py          # SQLite connections and schema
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

- `.env` and the SQLite database are gitignored.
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

For a multi-instance production deployment, replace SQLite with a managed
database and use a persistent volume if you keep SQLite.

## Troubleshooting

- **`ModuleNotFoundError: No module named 'app'`** — run commands from the
  `server_api/` directory.
- **CORS errors** — add the exact frontend origin to `CORS_ORIGINS` and restart
  Uvicorn.
- **`Address already in use`** — stop the process on port 8000 or run
  `uvicorn app.main:app --reload --port 8001`.
- **Forgot password is not implemented** — only register, login, session
  validation, and logout are currently supported.

## Task and subtask schema (BE-02)

Startup adds `tasks`, `subtasks`, and their indexes using `CREATE ... IF NOT
EXISTS`. Existing users, sessions, connection settings and transaction helpers
are unchanged. No existing tables are rebuilt. An incompatible pre-existing task
schema is not migrated by this initializer.

The database enforces required ownership, task/subtask primary keys, approved
category/priority/status enums, title lengths of 2–100 (with no surrounding ASCII
spaces), descriptions up to 500 characters, and nullable integer estimates of
1–1440 minutes. SQLite integer affinity may convert numeric strings or integral
floats to integers; strict request types belong in Pydantic validation.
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

```bash
cd server_api
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m pytest -q
```

`requirements-dev.txt` includes the existing runtime pins plus Pytest and HTTPX.
`tests/conftest.py` supplies deterministic `test_settings`, a fresh `test_app`,
`database_path` (uninitialized),
`initialized_database`, `db`, and `user_id` fixtures. All databases use Pytest's
temporary directories. `test_settings` overrides all current settings with
explicit test values and restores them after each test. `test_app` executes the
production application module after those settings are applied, so routes use
`/api` regardless of local environment settings, without replacing the cached
production app. HTTP tests should request `test_app` instead of importing
`app.main.app` at collection time;
`db` provides a transaction. For HTTP tests seed through a completed
`db_session()` before making requests so other connections see committed data.
The upgrade test uses a frozen auth-only schema and synthetic credentials.

Coordinate `app/database.py`, these fixtures, `pytest.ini`, and the development
requirements with BE-01 (#3) before merge. Configuration, authentication,
startup code and runtime requirements have not been changed by BE-02.
