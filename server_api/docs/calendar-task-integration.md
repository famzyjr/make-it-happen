# Calendar and task integration

All endpoints require the authenticated account's bearer session. Calendar blocks
remain independent records; a block may optionally reference one of that account's
tasks. A task may have any number of blocks, and standalone blocks remain valid.

## Calendar API

The existing `/api/schedules` routes are the calendar API:

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/api/schedules` | List the authenticated account's blocks, including nullable `task_id`. |
| `POST` | `/api/schedules` | Create a standalone or task-linked block; returns `201`. |
| `POST` | `/api/schedules/batch` | Atomically approve 1–50 blocks; each item may optionally supply a `task_id`; returns `201`. |
| `GET` | `/api/schedules/{schedule_id}` | Retrieve one owned block. |
| `PATCH` | `/api/schedules/{schedule_id}` | Update supplied fields, including rescheduling and relationship changes. |
| `DELETE` | `/api/schedules/{schedule_id}` | Delete one owned block; returns `204`. |
| `DELETE` | `/api/schedules` | Delete all blocks for the current owner. |

Create and batch items accept the existing fields `title`, `date`, `start_time`,
`end_time`, `category`, and `source` where applicable, plus optional
`task_id` (a task UUID or `null`). Existing clients can omit the new field and
continue creating standalone blocks. Schedule responses include `task_id` as a
UUID string or `null`.

Example task-linked create:

```json
{
  "title": "Prepare review",
  "date": "2035-04-12",
  "start_time": "09:00",
  "end_time": "10:00",
  "category": "Work",
  "task_id": "8c5bc678-90d5-4d9a-9ed4-dca67e62486c"
}
```

`PATCH` accepts `task_id` as an optional field. Omit it to preserve the current
relationship, provide another task UUID to change the relationship, and provide
`null` to unlink the block. Date/time fields use the existing `YYYY-MM-DD` and
`HH:MM` formats. The task due date is a separate deadline and is never inferred
from or changed by a scheduled interval.

A missing or foreign-owned task reference returns the same non-disclosing `422`
response:

```json
{"detail":"Task reference is invalid.","code":"invalid_task_reference","errors":[]}
```

An invalid reference rejects the whole create/batch/PATCH transaction. Other
existing schedule errors are unchanged: invalid field values return `422`,
missing or foreign schedule IDs return `404`, and a new or changed overlapping
interval returns `409` with the established `schedule_conflict` response. New
blocks and changed intervals remain subject to half-open overlap checks;
historical overlaps are preserved and non-time edits do not retroactively reject
them.

## Relationship and lifecycle rules

- The database composite foreign key and API validation both require the task
  and calendar block to have the same owner. A task can have multiple blocks.
- Linking, relinking, unlinking and task deletion serialize on the owner row
  before locking task/schedule rows. Task deletion unlinks all associated blocks
  and deletes the task in one transaction. It preserves each block's stored
  title, date, interval, category, source and ID.
- Completing or reopening a task does not change its calendar blocks. Deleting a
  block does not affect its task.
- Stored block titles are snapshots. Editing a task does not rewrite those
  snapshots; clients can show the current task title by resolving `task_id` to
  the current task record and falling back to the stored title if unavailable.
- No historical link is inferred from equal titles. AI-generated proposal titles
  do not establish task relationships. An approved batch may carry a `task_id`
  only when the user/client explicitly supplied that association; the server
  validates it before saving.
- Due dates remain independent calendar dates. Linking or rescheduling a block
  does not mutate a task deadline.

## Frontend integration

- Treat `task_id` as nullable and map it to the client's task identifier. Send
  it on create or batch approval only for an explicit association.
- On PATCH, omit `task_id` to keep the current link; send `null` to remove it.
  Reschedule by PATCHing the existing block rather than deleting/recreating it,
  and preserve its `task_id` unless the user changes that association.
- Display a linked task's current title by looking up `task_id`; retain the saved
  block title as fallback/snapshot. Do not match tasks to blocks by title.
- After task deletion, keep calendar blocks and refresh their representations;
  the API atomically returns them to standalone state (`task_id: null`).
  Completion/reopening should not delete or unlink blocks.
- For AI approval, do not manufacture task links from generated titles. Attach a
  task ID only from an explicit user selection, then submit the approved batch.

## Database migration

Migration `0003_schedule_task_links` adds nullable `schedules.task_id`, a
unique `(user_id, id)` task key, a deferred composite same-owner foreign key,
and a partial `(user_id, task_id)` index. Existing task and calendar rows are
preserved with the new field set to `null`; no title-based backfill occurs. The
migration is additive and leaves migrations 0001/0002 and their checksums
unchanged.
