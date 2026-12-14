# Frontend API integration guide

The API prefix defaults to `/api` and may be configured by the deployment.
Task, capture, Do-Next, and calendar endpoints below require
`Authorization: Bearer <access_token>`. Obtain a token from
`/api/auth/login` or `/api/auth/register`; refresh the session by asking the
user to sign in again after a `401`.

## Recommended journey

1. **Capture** text, an image, or a supported PDF. Keep returned drafts in
   frontend state; capture does not create database records.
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

### Image and PDF

`POST /api/captures/extract-file` with `multipart/form-data` fields `file` and
`timezone`. Accepts one single-frame JPEG or PNG (up to 5,000,000 bytes / 5 MB
decimal and 16,000,000 decoded pixels), or one unencrypted text-layer PDF (up
to 5,000,000 bytes, 10 pages, and 10,000 extracted characters). Scanned PDFs
without a readable text layer are not OCRed; ask the user to paste the text.
Use the browser's `FormData`; do not set the multipart `Content-Type` header
manually, so the browser can add its boundary.

Image, PDF, and text capture return the same draft shape. Nothing is persisted,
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

### Frontend task service and context interfaces

The existing client adapters keep the API mapping in
`client/src/services/taskService.js`. Task consumers may use the
`appendSubtasks(taskId, subtasks, session, signal)`,
`updateSubtask(taskId, subtaskId, changes, session, signal)`,
`deleteSubtask(taskId, subtaskId, session, signal)`, and
`generateTaskBreakdown(payload, session, signal)` exports. These methods accept
the authenticated session and return the frontend-mapped complete task, except
for breakdown, which returns transient suggestions.

`TaskContext` continues to expose `tasks`, loading/error state, and existing
task create/update/delete/toggle operations. Subtask mutations also reconcile
canonical server state through `replaceTask(updatedTask)`. Consumers must not
mutate task or subtask arrays locally and must not infer completion from parent
status or subtask progress.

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
| `413`, `415` | Upload too large, unsupported, encrypted, over PDF limits, or lacks a readable PDF text layer. Choose a supported JPEG/PNG or unencrypted text-layer PDF within the stated limits. |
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

## Calendar blocks and linked tasks

Calendar blocks use the existing `/api/schedules` API and are scoped to the
current account:

- `GET /api/schedules` lists blocks; `POST /api/schedules` creates a block;
  `POST /api/schedules/batch` atomically approves 1–50 blocks.
- `GET /api/schedules/{schedule_id}` reads a block; `PATCH` updates supplied
  fields, including date/time rescheduling; `DELETE` removes one block. The
  collection `DELETE /api/schedules` clears the account's blocks.
- Every block response includes nullable `task_id`. Create/batch items may omit
  it for a standalone block or provide an explicit task UUID. On PATCH, omit
  `task_id` to preserve the link, provide a task UUID to link/change it, or
  provide `null` to unlink.
- Missing and foreign-owned task IDs share the safe `422` response
  `{"detail":"Task reference is invalid.","code":"invalid_task_reference","errors":[]}`.
  Do not probe or reveal foreign task details.
- Multiple blocks may reference one task. The API and database enforce
  same-owner links. AI-generated titles do not imply links; only an explicit
  user-selected task ID may be included in an approved batch.

New or changed intervals use half-open `[start_time, end_time)` overlap checks;
adjacent blocks are allowed. `409 schedule_conflict` means no requested create
or batch item was saved. Historical overlapping intervals remain intact, and
non-time edits do not reject them. After a `409`, retain the proposal for user
review. After an ambiguous network failure, reload `GET /api/schedules` before
deciding whether to resubmit; do not automatically retry POST requests.

Reschedule an existing block with PATCH and retain its `task_id` unless the user
changes the association. Task completion and reopening preserve linked blocks.
Deleting a task atomically sets `task_id` to `null` on its blocks and deletes
the task; each block's saved title, date, interval, category, source, and ID
remain. Task deadlines are independent of scheduled intervals. Stored block
titles are snapshots; display the current task title by looking up `task_id`,
with the stored title as fallback. Never infer links by matching titles.

In the frontend, **Scheduled work** on task details lists all linked blocks and
supports adding, rescheduling and deleting individual work sessions.

See [Calendar and task integration](calendar-task-integration.md) for examples
and the complete relationship lifecycle contract.

## Readiness and regression evidence

| Capability | Status | Existing evidence |
| --- | --- | --- |
| Text/image/PDF capture into editable, non-persisted drafts | Ready | `tests/test_extraction.py`, `tests/test_image_extraction.py`, `tests/test_pdf_extraction.py` |
| Discarding unconfirmed drafts without writes | Ready | Read-only/persistence-boundary capture tests |
| Breakdown for unsaved and existing tasks | Ready | `tests/test_breakdown.py` |
| Creating tasks with selected subtasks; appending selected subtasks | Ready | `tests/test_tasks.py`, `tests/test_subtasks.py` |
| Task/subtask editing, deletion, and independent completion | Ready | `tests/test_tasks.py`, `tests/test_subtasks.py` |
| Do-Next explanations and first incomplete subtask | Ready | `tests/test_do_next.py`, `tests/test_do_next_integration.py` |
| Confirmed progress persistence and account ownership | Ready | PostgreSQL-backed task, subtask, and Do-Next integration tests |
| Persistent linked task/calendar blocks and lifecycle | Ready | `tests/test_calendar_task_links.py`, `tests/test_schedules.py`, `tests/test_tasks.py` |
| Versioned migration from populated schemas and restore | Ready | `tests/test_migrations.py`, `verification_tests/test_migration_restore.py` |
| Multi-block task management in the frontend | Ready | Task details and Calendar share the schedule provider and edit individual blocks by ID. |

Calendar relationships reuse the existing schedule endpoints. Migration 0003
adds nullable `schedules.task_id` and a same-owner composite foreign key; existing
blocks are preserved unlinked. No links are inferred from titles. See the
[calendar and task integration contract](calendar-task-integration.md).

Deferred: a shared AI quota store for multi-instance deployments (the current
limiter is process-local), write idempotency keys, and live AI-quality evaluation.
Automated verification uses fake providers and does not assess Gemini output quality.

### Verification before a live user pilot

- Run the integrated flow against a non-production API and database. Verify
  registration, sign-in and sign-out, persistence after reload, task and schedule
  mutations, and isolation between test accounts.
- Assess live AI extraction on representative notes, photos, and text-layer PDFs
  in a controlled test environment.
- Open camera capture on a physical phone and check permission handling, photo
  selection, and upload through to the draft review screen.

Final focused verification on the disposable PostgreSQL 14.20 harness:
`tests/test_migrations.py` (40 passed); calendar/task and schedule regressions
(169 passed); PDF/image/text capture regressions (156 passed, 19 skipped because
the PDF sandbox worker requires Linux); backup/restore and PostgreSQL safety
regressions (39 passed). Frontend verification: `npm ci`, 37 tests passed,
production build succeeded, and the schedule adapter plus SEC-02 credential
isolation tests passed (7 tests). No live Gemini or production service was used.
