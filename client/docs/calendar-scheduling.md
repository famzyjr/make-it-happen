# Calendar scheduling integration

The calendar uses the session-scoped `ScheduleProvider` and `TaskProvider` already installed by `SessionBoundary`. The server owns calendar IDs and task relationships. Calendar local dates use `YYYY-MM-DD`, times use `HH:MM`, and a block stays within one calendar date.

## Task detail handoff

Phase 6.3 task detail already reads linked blocks in **Scheduled work** and refreshes the calendar after deleting a task. In Phase 6.6, import the controlled dialog from `src/components/planner/ScheduleDialog.jsx` to add scheduling and individual block controls to that section.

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
- Keep the list of blocks whose `taskId === task.id`, sort them by date and start time, and give each block its own edit control. Keep **Schedule session** available alongside existing blocks. Keep the existing `refreshSchedules()` call after a successful task deletion to display the server’s atomic unlinking. Completion and reopening leave the linked blocks in place. Keep the task deadline field independent.
- After incorporating Phase 6.2, check the Calendar task panel’s embedded Capture tab against the updated Capture interface. The calendar schedules confirmed tasks from `TaskProvider`.

## Recovery

A 409 keeps the current form or proposal editable and displays the conflicting intervals returned by the API. Following a lost write response, the dialog refreshes the canonical calendar and checks the submitted changes. The API supplies no idempotency key, so an equivalent newly visible block is the evidence available for an ambiguous create. An unverified write requires a user-initiated retry after a successful read. Drafts live in the mounted workspace and are discarded when the authenticated session changes.
