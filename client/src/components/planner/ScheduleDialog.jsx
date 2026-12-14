import { useLayoutEffect, useRef, useState } from "react";
import { useSchedule } from "../../context/ScheduleContext";
import { useTasks } from "../../context/TaskContext";
import { Feedback } from "../ui/Feedback";
import Modal from "../ui/Modal";
import { Button } from "../ui/Primitives";
import { dateKey } from "./calendarDates";
import ScheduleFields from "./ScheduleFields";
import { scheduleFields, validateSchedule } from "./scheduleDraft";
import { useScheduleWrite } from "./useScheduleWrite";

export default function ScheduleDialog({ open, block, task, date, onClose, onSaved }) {
  if (!open) return null;
  return <ScheduleEditor key={block?.id ?? task?.id ?? "new"} {...{ block, task, date, onClose, onSaved }} />;
}

function editorValues(block, task, date) {
  return {
    title: block?.title ?? task?.title ?? "",
    taskId: block ? block.taskId ?? null : task?.id ?? null,
    category: block?.category ?? task?.category ?? "Personal",
    date: block?.date ?? date ?? dateKey(),
    startTime: block?.startTime ?? "09:00",
    endTime: block?.endTime ?? "10:00",
  };
}

function ScheduleEditor({ block, task, date, onClose, onSaved }) {
  const { tasks, taskError, isTasksLoading, refreshTasks } = useTasks();
  const { isLoadingSchedules, scheduleError, refreshSchedules } = useSchedule();
  const [initial] = useState(() => editorValues(block, task, date));
  const [draft, setDraft] = useState(initial);
  const [validation, setValidation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const keepButton = useRef(null);
  const deleteButton = useRef(null);

  useLayoutEffect(() => {
    if (deleting) keepButton.current?.focus();
  }, [deleting]);

  function keepBlock() {
    setDeleting(false);
    requestAnimationFrame(() => deleteButton.current?.focus());
  }
  const { pending, error, needsCheck, write } = useScheduleWrite();
  const canSubmit = !pending && !isLoadingSchedules && !scheduleError;

  async function perform(operation) {
    const finished = await write(operation);
    if (!finished) return;
    onSaved?.({ action: finished.kind, id: block?.id, date: finished.fields?.date ?? draft.date });
    onClose();
  }

  function save(event) {
    event.preventDefault();
    if (!canSubmit || deleting || needsCheck) return;
    const values = scheduleFields(draft);
    const issue = validateSchedule(values);
    setValidation(issue);
    if (issue) return;

    if (!block) {
      void perform({ kind: "create", fields: values });
      return;
    }

    const fields = Object.fromEntries(Object.entries(values).filter(([key, value]) => initial[key] !== value));
    if (!Object.keys(fields).length) {
      onClose();
      return;
    }
    void perform({ kind: "patch", id: block.id, fields });
  }

  return (
    <Modal open title={deleting ? "Delete this block?" : block ? "Edit calendar block" : task ? "Schedule a work session" : "Add calendar block"}
      onClose={onClose} pending={pending}>
      <form className="space-y-4" onSubmit={save}>
        {error && <Feedback tone="error">{error}</Feedback>}
        {scheduleError && !needsCheck && <Feedback tone="warning">
          The calendar could not be loaded. <Button variant="ghost" onClick={() => void refreshSchedules()}>Retry calendar</Button>
        </Feedback>}
        {deleting ? (
          <p className="ui-description">Delete “{draft.title}” from the calendar? Any linked task is kept.</p>
        ) : (
          <>
            <fieldset className="min-w-0" disabled={pending || needsCheck}>
              <ScheduleFields value={draft} onChange={setDraft} tasks={tasks} saved={Boolean(block)} initialFocus />
            </fieldset>
            {isTasksLoading && <p className="text-sm text-muted" role="status">Loading tasks…</p>}
            {taskError && <Feedback tone="warning">
              Tasks could not be loaded. <Button variant="ghost" onClick={() => void refreshTasks()}>Retry tasks</Button>
            </Feedback>}
            {validation && <Feedback tone="error">{validation}</Feedback>}
          </>
        )}
        <div className="ui-dialog-actions">
          {block && !deleting && !needsCheck && (
            <Button ref={deleteButton} variant="danger" disabled={pending} onClick={() => setDeleting(true)}>Delete block</Button>
          )}
          {deleting && !needsCheck && <Button ref={keepButton} variant="secondary" disabled={pending} onClick={keepBlock}>Keep block</Button>}
          {needsCheck ? (
            <Button disabled={pending} onClick={() => void perform()}>Check calendar</Button>
          ) : deleting ? (
            <Button variant="danger" disabled={!canSubmit}
              onClick={() => void perform({ kind: "delete", id: block.id })}>Delete permanently</Button>
          ) : (
            <Button type="submit" disabled={!canSubmit}>
              {pending ? "Saving…" : "Save block"}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
