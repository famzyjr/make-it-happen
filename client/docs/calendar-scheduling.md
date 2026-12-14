# Calendar scheduling integration

The calendar uses the session-scoped `ScheduleProvider` and `TaskProvider` already installed by `SessionBoundary`. The server owns calendar IDs and task relationships. Calendar local dates use `YYYY-MM-DD`, times use `HH:MM`, and a block stays within one calendar date.

## Task detail

**Scheduled work** lists the task’s linked blocks in date and start-time order. **Schedule session** opens the same editor as Calendar with the current task preselected. Each row opens the saved block by ID for editing, rescheduling, or deletion.

```jsx
<ScheduleDialog
  open={Boolean(editor)}
  task={editor?.task}
  block={editor?.block}
  date={editor?.date}
  onClose={() => setEditor(null)}
  onSaved={({ action, id, date }) => {
    // Optional confirmation or navigation for the host screen.
  }}
/>
```

- Set `editor` to `{ task }` from the task detail’s **Schedule session** action. Provide the task’s `id`, `title`, and `category`. The dialog defaults to the browser’s current date and 09:00–10:00. Supply `date` to start on a different calendar date.
- Set `editor` to `{ block }` to edit one existing block. Pass the object from `useSchedule().scheduleBlocks` with its `id`, `taskId`, saved `title`, `date`, `startTime`, `endTime`, and `category`. The dialog submits changed fields by block ID and handles delete confirmation.
- `onSaved` receives `action` as `create`, `patch`, or `delete`. The `id` is the existing block ID for edits and deletes. For lists, use the provider’s updated records. The dialog calls `onClose` after `onSaved` and restores focus to its opening control if that control is still mounted.
- Task details refreshes the shared schedule after successful edits and task deletion. The server unlinks blocks when a task is deleted. Completion and reopening preserve the links. The task deadline stays independent of scheduled intervals.
- Calendar’s task panel reads confirmed active tasks from `TaskProvider` and offers quick scheduling and the session timer. Use My Tasks for task management and Capture for manual and AI draft review.

## Recovery

A 409 keeps the current form or proposal editable and displays the conflicting intervals returned by the API. Following a lost write response, the dialog refreshes the canonical calendar and checks the submitted changes. The API supplies no idempotency key, so an equivalent newly visible block is the evidence available for an ambiguous create. An unverified write requires a user-initiated retry after a successful read. Drafts live in the mounted workspace and are discarded when the authenticated session changes.
