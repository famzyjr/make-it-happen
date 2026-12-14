# Frontend API integration guide

The API prefix defaults to `/api` and may be configured by the deployment.
Task, capture, and Do-Next endpoints below require
`Authorization: Bearer <access_token>`. Obtain a token from
`/api/auth/login` or `/api/auth/register`; refresh the session by asking the
user to sign in again after a `401`.

## Recommended journey

1. **Capture** text or an image. Keep the returned drafts in frontend state;
   capture does not create database records.
2. **Understand** an unsaved draft with `POST /api/tasks/breakdown`. For an
   existing task, first load it, then send its title, description, due date,
   and current subtask titles to the same endpoint.
3. **Review** the draft and suggestions. They remain editable and disposable
   until the user confirms them. Send only selected subtasks when saving.
4. **Organise** by editing the confirmed task and its subtasks, or append
   selected new subtasks to an existing task.
5. **Prioritise** with `GET /api/tasks/do-next?timezone=<IANA timezone>`.
   Preserve the server's item order and display its `reason`.
6. **Act** on `next_subtask` when present. Its selection is the incomplete
   subtask with the lowest `position`, not necessarily position zero.

## Capture drafts (transient)

### Text

`POST /api/captures/extract`

```json
{
  "text": "Prepare the showcase by Thursday. Bring the demo phone.",
  "timezone": "Africa/Lagos"
}
```

```json
{
  "drafts": [{
    "title": "Prepare the showcase",
    "description": "Bring the demo phone.",
    "due_date": "2026-12-10",
    "warnings": []
  }],
  "warnings": []
}
```

`text` must be a string of 1–10,000 characters; whitespace-only strings are
rejected. `timezone` must be a valid IANA timezone. The response has at most
five drafts; an empty `drafts` array is a valid no-action result.

### Image

`POST /api/captures/extract-file` with `multipart/form-data` fields `file` and
`timezone`. Accepts one single-frame JPEG or PNG, up to 5,000,000 bytes
(5 MB, decimal) and 16,000,000 pixels.
Use the browser's `FormData`; do not set the multipart `Content-Type` header
manually, so the browser can add its boundary.
PDF upload is not part of the currently merged API contract.

Image and text capture return the same draft shape. Nothing is persisted,
including on provider errors. Discarding a draft therefore requires no API
call; remove it from frontend state. Preserve each draft's `warnings` for
review.

## AI breakdown (transient suggestions)

`POST /api/tasks/breakdown`

```json
{
  "title": "Prepare the showcase",
  "description": "Bring the demo phone.",
  "due_date": "2026-12-10",
  "existing_subtasks": ["Draft the outline"]
}
```

`description`, `due_date`, and `existing_subtasks` are optional; use
`existing_subtasks: []` for a new task. Example response:

```json
{
  "subtasks": [
    {"title": "Rehearse the walkthrough", "estimated_minutes": 20}
  ],
  "warnings": []
}
```

The endpoint accepts a 2–100 character title, a description of at most 500
characters, a real `YYYY-MM-DD` date, and up to eight existing titles (each
2–100 characters). It returns suggestions only, never looks up or writes a
task. Existing titles are caller-supplied context for avoiding duplicates;
the frontend should send the current task's titles and submit only the
user-selected suggestions to the append endpoint. At eight existing
subtasks, the response is an empty suggestion list.

## Confirmed tasks and subtasks

### Create, list, read, edit, and delete tasks

- `POST /api/tasks` — create a task and selected subtasks atomically; returns
  `201` and the complete task.
- `GET /api/tasks` — returns `{"items": [...]}`, scoped to the current account.
- `GET /api/tasks/{task_id}` — returns one task with subtasks ordered by
  `position`.
- `PATCH /api/tasks/{task_id}` — update supplied task fields only.
- `DELETE /api/tasks/{task_id}` — deletes the task and its subtasks; returns
  `204` with no body.

Create example (include only suggestions the user selected):

```json
{
  "title": "Prepare the showcase",
  "description": "Bring the demo phone.",
  "category": "work",
  "priority": "high",
  "status": "pending",
  "due_date": "2026-12-10",
  "estimated_minutes": 45,
  "subtasks": [
    {"title": "Draft the outline", "estimated_minutes": 15}
  ]
}
```

Task responses have this shape; IDs and timestamps are server-generated:

```json
{
  "id": "338075ba-5075-4751-b869-633c279dd682",
  "title": "Prepare the showcase",
  "description": "Bring the demo phone.",
  "category": "work",
  "priority": "high",
  "status": "pending",
  "due_date": "2026-12-10",
  "estimated_minutes": 45,
  "created_at": "2026-12-10T08:00:00Z",
  "updated_at": "2026-12-10T08:00:00Z",
  "completed_at": null,
  "subtasks": [{
    "id": "ab63fdec-464d-4512-8ddf-a29a32b22cdb",
    "title": "Draft the outline",
    "estimated_minutes": 15,
    "position": 0,
    "completed_at": null
  }]
}
```

Allowed categories: `personal`, `education`, `work`, `project`, `other`.
Priorities: `low`, `medium`, `high`. Task statuses: `pending`,
`in_progress`, `completed`. Defaults are `personal`, `medium`, and `pending`;
description defaults to an empty string, and subtasks to an empty list.

Task and subtask titles are trimmed and must be 2–100 characters.
Descriptions may contain at most 500 characters. Dates must be real calendar
dates in `YYYY-MM-DD` format. Estimates are nullable whole minutes from 1 to
1440. A task may have at most eight subtasks; create accepts zero to eight.
Unknown fields are rejected. `PATCH` requires at least one editable field;
`null` clears `due_date` or an estimate.

### Append and manage subtasks

- `POST /api/tasks/{task_id}/subtasks` — append 1–8 selected subtasks; returns
  `201` and the full updated task.
- `PATCH /api/tasks/{task_id}/subtasks/{subtask_id}` — update `title`,
  `estimated_minutes`, and/or `completed`; returns the full updated task.
- `DELETE /api/tasks/{task_id}/subtasks/{subtask_id}` — delete one subtask;
  returns the full updated task.

Append request:

```json
{
  "subtasks": [
    {"title": "Rehearse the walkthrough", "estimated_minutes": 20}
  ]
}
```

Append is atomic. If the task would exceed eight total subtasks, the server
returns `409` with
`{"detail":"A task can have at most 8 subtasks.","code":"subtask_capacity_exceeded"}`
and adds none. Refresh the task before offering another append. Deleted
subtasks can leave position gaps; use returned array order/positions rather
than assuming positions are contiguous.

To complete or reopen a subtask, send `{"completed": true}` or
`{"completed": false}`. Completion is stored in `completed_at`. Parent task
completion is independent: patch the task's `status` separately. Completing
or reopening the parent does not change subtask completion, and subtask
updates do not complete the parent. Completing a task sets its
`completed_at`; reopening it clears that timestamp.

## Do-Next

`GET /api/tasks/do-next?timezone=Africa%2FLagos`

`timezone` is required and must be a valid IANA timezone. Response:

```json
{
  "items": [{
    "task_id": "338075ba-5075-4751-b869-633c279dd682",
    "title": "Prepare the showcase",
    "reason": "Due today. High priority.",
    "next_subtask": {
      "id": "ab63fdec-464d-4512-8ddf-a29a32b22cdb",
      "title": "Draft the outline",
      "estimated_minutes": 15
    }
  }]
}
```

The endpoint returns at most three unfinished tasks, in server ranking order,
with a human-readable deadline/priority/progress explanation. `next_subtask`
is `null` when every subtask is complete or there are no subtasks. A task
whose subtasks are all complete can still be recommended until its parent is
marked `completed`. This endpoint is read-only and does not call AI.

## Errors and recovery

| Status | Meaning and frontend action |
| --- | --- |
| `401` | Missing, expired, revoked, or invalid bearer session. Sign in again; do not retry unchanged. |
| `404` | Task/subtask is missing or not owned by this account. Refresh the account's task list. Foreign and missing records intentionally share the same response. |
| `409` | Subtask capacity exceeded; append made no changes. Refresh the task and let the user revise the selection. |
| `413`, `415` | Image too large or unsupported. Choose a JPEG/PNG within the stated limits. |
| `422` | Invalid request (including date, timezone, title, estimate, or body shape). Show a safe field-level message and preserve the user's edits. |
| `429` | AI suggestion quota reached. Respect the `Retry-After` header and keep the draft available. |
| `502` | AI output was unusable or refused. Keep the input and allow retry or manual entry. |
| `503`, `504` | AI is unavailable, unconfigured, or timed out. Keep the input; offer retry/manual entry. |
| `500` | A database/recommendation operation failed. Keep local edits; reload before retrying a write if its response was lost. |

Task validation responses use a `detail` array with `loc`, `msg`, and `type`;
user-supplied input is not echoed. AI errors use `detail` and `code`; rate
limits include `Retry-After` when applicable. Because create requests do not
accept an idempotency key, reconcile an uncertain create by refreshing
`GET /api/tasks` before retrying.

## Readiness and regression evidence

| Capability | Status | Existing evidence |
| --- | --- | --- |
| Text/image capture into editable, non-persisted drafts | Ready | `tests/test_extraction.py`, `tests/test_image_extraction.py` |
| Discarding unconfirmed drafts without writes | Ready | Read-only/persistence-boundary capture tests |
| Breakdown for unsaved and existing tasks | Ready | `tests/test_breakdown.py` |
| Creating tasks with selected subtasks; appending selected subtasks | Ready | `tests/test_tasks.py`, `tests/test_subtasks.py` |
| Task/subtask editing, deletion, and independent completion | Ready | `tests/test_tasks.py`, `tests/test_subtasks.py` |
| Do-Next explanations and first incomplete subtask | Ready | `tests/test_do_next.py`, `tests/test_do_next_integration.py` |
| Confirmed progress persistence and account ownership | Ready | PostgreSQL-backed task, subtask, and Do-Next integration tests |
| Blockers corrected for this review | None | No implementation defect preventing the stated MVP workflows was found. |

No new endpoints, tables, migrations, or duplicate regression tests are needed.
Deferred: a shared AI quota store for multi-instance deployments (the current
limiter is process-local), write idempotency keys, and live AI-quality
evaluation. Automated verification uses a fake provider and does not assess
Gemini output quality.

Verification for this assessment: 12 focused tests passed on the approved
disposable PostgreSQL harness. The broader suite was intentionally stopped
because each test provisions an isolated database and the run was progressing
slowly; no full-suite pass is claimed.
