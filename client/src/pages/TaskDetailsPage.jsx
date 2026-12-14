import { useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Check, Pencil, Plus, Trash2, ListTodo, WandSparkles } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { EmptyState, ErrorState, Feedback, LoadingState } from "../components/ui/Feedback";
import { PageContainer, PageHeader } from "../components/ui/Page";
import { Badge, Button, ButtonLink, Card, FormControl } from "../components/ui/Primitives";
import Modal, { ConfirmDialog } from "../components/ui/Modal";
import ScheduleDialog from "../components/planner/ScheduleDialog";
import { byStart, interval } from "../components/planner/calendarDates";
import AddTaskModal from "../components/tasks/AddTaskModal";
import { useTasks } from "../context/TaskContext";
import { useAuth } from "../context/AuthContext";
import { useSchedule } from "../context/ScheduleContext";
import { isSessionCurrent } from "../services/sessionUtils";
import { appendSubtasks, deleteSubtask, generateTaskBreakdown, updateSubtask } from "../services/taskService";

function SubtaskModal({ subtask, onClose, onSubmit, pending, actionError }) {
  const [title, setTitle] = useState(subtask?.title || "");
  const [estimate, setEstimate] = useState(
    subtask?.estimated_minutes != null ? String(subtask.estimated_minutes) : ""
  );
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed.length < 2) {
      setError("Subtask title must contain at least 2 characters.");
      return;
    }
    if (estimate !== "" && (!/^\d+$/.test(estimate) || Number(estimate) < 1 || Number(estimate) > 1440)) {
      setError("Enter a whole number from 1 to 1,440.");
      return;
    }
    setError("");
    await onSubmit({
      title: trimmed,
      estimatedMinutes: estimate,
    });
  }

  return (
    <Modal
      open={Boolean(subtask)}
      title={subtask?.id ? "Edit subtask" : "Add subtask"}
      onClose={onClose}
      pending={pending}
    >
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        {(error || actionError) && <Feedback tone="error">{error || actionError}</Feedback>}
        <FormControl
          label="Subtask title"
          required
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          data-initial-focus
        />
        <FormControl
          label="Estimated minutes"
          type="number"
          min={1}
          max={1440}
          value={estimate}
          onChange={(event) => setEstimate(event.target.value)}
        />
        <div className="ui-dialog-actions border-t border-line pt-4">
          <Button variant="secondary" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : subtask?.id ? "Save changes" : "Add subtask"}</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function TaskDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { session } = useAuth();
  const { tasks, isTasksLoading, taskError, refreshTasks, updateTask, deleteTask, toggleTask, replaceTask } = useTasks();
  const { scheduleBlocks, isLoadingSchedules, scheduleError, refreshSchedules } = useSchedule();
  const task = tasks.find((item) => item.id === id);
  const [editingTask, setEditingTask] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState(false);
  const [subtaskModal, setSubtaskModal] = useState(null);
  const [subtaskToDelete, setSubtaskToDelete] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [selectedSuggestions, setSelectedSuggestions] = useState(new Set());
  const [isGenerating, setIsGenerating] = useState(false);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState("");
  const [scheduleEditor, setScheduleEditor] = useState(null);
  const [scheduleNotice, setScheduleNotice] = useState("");
  const scheduleButton = useRef(null);

  const linkedBlocks = scheduleBlocks.filter((block) => block.taskId === id).sort(byStart);

  const subtasks = task?.subtasks || [];
  const completedCount = subtasks.filter((subtask) => subtask.completed_at).length;
  const progress = subtasks.length ? Math.round((completedCount / subtasks.length) * 100) : 0;

  async function handleTaskSubmit(values) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession) || pending) return;
    setPending(true);
    setActionError("");
    try {
      await updateTask(task.id, values);
      if (isSessionCurrent(requestSession)) setEditingTask(false);
    } finally {
      if (isSessionCurrent(requestSession)) setPending(false);
    }
  }

  async function handleDeleteTask() {
    const requestSession = session;
    if (!isSessionCurrent(requestSession) || pending) return;
    setPending(true);
    setActionError("");
    try {
      const deleted = await deleteTask(task.id);
      if (deleted && isSessionCurrent(requestSession)) {
        setTaskToDelete(false);
        void refreshSchedules();
        navigate("/tasks");
      }
    } catch (error) {
      if (isSessionCurrent(requestSession)) setActionError(error.message || "Unable to delete your task.");
    } finally {
      if (isSessionCurrent(requestSession)) setPending(false);
    }
  }

  async function handleToggleTask() {
    if (pending) return;
    setPending(true);
    setActionError("");
    try {
      await toggleTask(task.id);
    } catch (error) {
      setActionError(error.message || "Unable to update your task.");
    } finally {
      setPending(false);
    }
  }

  async function runSubtaskMutation(request) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession) || pending) return null;
    setPending(true);
    setActionError("");
    try {
      const updated = await request(requestSession);
      if (isSessionCurrent(requestSession)) replaceTask(updated);
      return updated;
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        if (error.status === 409) {
          await refreshTasks();
          setActionError("A task can have at most 8 subtasks. The task has been refreshed.");
        } else {
          setActionError(error.message || "Unable to update the subtask.");
        }
      }
      return null;
    } finally {
      if (isSessionCurrent(requestSession)) setPending(false);
    }
  }

  async function handleSubtaskSubmit(values) {
    if (!task) return;
    const requestSession = session;
    let updated;
    if (subtaskModal?.id) {
      updated = await runSubtaskMutation((requestSessionValue) =>
        updateSubtask(task.id, subtaskModal.id, values, requestSessionValue)
      );
    } else {
      if (subtasks.length + 1 > 8) {
        setActionError("A task can have at most 8 subtasks.");
        return;
      }
      updated = await runSubtaskMutation((requestSessionValue) =>
        appendSubtasks(task.id, [values], requestSessionValue)
      );
    }
    if (updated && isSessionCurrent(requestSession)) setSubtaskModal(null);
  }

  async function handleSubtaskToggle(subtask) {
    await runSubtaskMutation((requestSession) =>
      updateSubtask(task.id, subtask.id, { completed: !subtask.completed_at }, requestSession)
    );
  }

  async function handleDeleteSubtask() {
    if (!subtaskToDelete) return;
    const updated = await runSubtaskMutation((requestSession) =>
      deleteSubtask(task.id, subtaskToDelete.id, requestSession)
    );
    if (updated) {
      setSubtaskToDelete(null);
      setSuggestions((items) => items.filter((item) => item.title !== subtaskToDelete.title));
    }
  }

  async function generateSuggestions() {
    if (!task || isGenerating) return;
    setIsGenerating(true);
    setActionError("");
    try {
      const response = await generateTaskBreakdown(
        {
          title: task.title,
          description: task.description,
          dueDate: task.dueDate,
          existingSubtasks: subtasks.map((subtask) => subtask.title),
        },
        session
      );
      setSuggestions(response.subtasks || []);
      setSelectedSuggestions(new Set());
    } catch (error) {
      setActionError(error.message || "Unable to generate subtask suggestions.");
    } finally {
      setIsGenerating(false);
    }
  }

  async function appendSuggestions() {
    const selected = suggestions.filter((_, index) => selectedSuggestions.has(index));
    if (!selected.length) return;
    if (subtasks.length + selected.length > 8) {
      setActionError(`This would exceed 8 subtasks. Select ${8 - subtasks.length} or fewer.`);
      return;
    }
    const updated = await runSubtaskMutation((requestSession) =>
      appendSubtasks(
        task.id,
        selected.map((item) => ({
          title: item.title,
          estimatedMinutes: item.estimated_minutes ?? "",
        })),
        requestSession
      )
    );
    if (updated) {
      setSuggestions([]);
      setSelectedSuggestions(new Set());
    }
  }

  function openScheduleEditor(editor) {
    setScheduleNotice("");
    setScheduleEditor(editor);
  }

  function handleScheduleSaved({ action }) {
    const trigger = scheduleEditor.trigger;
    if (trigger) requestAnimationFrame(() => {
      if (!trigger.isConnected) scheduleButton.current?.focus();
    });
    setScheduleNotice({
      create: "Work session added.",
      patch: "Work session updated.",
      delete: "Work session deleted.",
    }[action]);
    void refreshSchedules();
  }

  function openSubtaskEditor(subtask) {
    setActionError("");
    setSubtaskModal(subtask);
  }

  return (
    <PageContainer width="narrow">
      <ButtonLink to="/tasks" variant="ghost" className="-ml-3 mb-3">
        <ArrowLeft size={18} aria-hidden="true" /> Back to My Tasks
      </ButtonLink>
      <PageHeader
        title={task?.title || "Task details"}
        actions={task ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setEditingTask(true)}>
              <Pencil size={17} aria-hidden="true" /> Edit
            </Button>
            <Button variant={task.status === "Completed" ? "secondary" : "primary"} onClick={() => void handleToggleTask()} disabled={pending}>
              <Check size={17} aria-hidden="true" /> {task.status === "Completed" ? "Reopen task" : "Complete task"}
            </Button>
          </div>
        ) : null}
      />

      {actionError && !subtaskModal && <Feedback tone="error" className="mb-4">{actionError}</Feedback>}
      {isTasksLoading && <LoadingState>Loading task…</LoadingState>}
      {taskError && <ErrorState onRetry={() => void refreshTasks()}>{taskError}</ErrorState>}
      {!isTasksLoading && !taskError && !task && (
        <EmptyState icon={ListTodo} title="Task unavailable" description="Check My Tasks for your current tasks." />
      )}

      {task && (
        <div className="space-y-5">
          <Card className="space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap gap-2">
              <Badge tone={task.status === "Completed" ? "success" : "neutral"}>{task.status}</Badge>
              <Badge>{task.category}</Badge>
              <Badge tone={task.priority === "High" ? "error" : task.priority === "Medium" ? "warning" : "success"}>
                {task.priority} priority
              </Badge>
            </div>
            {task.description ? (
              <p className="whitespace-pre-wrap wrap-anywhere text-sm text-ink">{task.description}</p>
            ) : (
              <p className="text-sm text-muted">No description.</p>
            )}
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted">Due date</dt>
                <dd className="font-medium">{task.dueDate ? <time dateTime={task.dueDate}>{task.dueDate}</time> : "No deadline"}</dd>
              </div>
              <div>
                <dt className="text-muted">Estimate</dt>
                <dd className="font-medium">{task.estimatedMinutes ? `${task.estimatedMinutes} minutes` : "No estimate"}</dd>
              </div>
              <div>
                <dt className="text-muted">Subtask progress</dt>
                <dd className="font-medium">{completedCount}/{subtasks.length} complete · {progress}%</dd>
              </div>
            </dl>
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Subtasks</h2>
                <p className="text-sm text-muted">{subtasks.length}/8 used</p>
              </div>
              <Button variant="secondary" onClick={() => openSubtaskEditor({})} disabled={subtasks.length >= 8 || pending}>
                <Plus size={17} aria-hidden="true" /> Add subtask
              </Button>
            </div>

            {subtasks.length ? (
              <ul className="space-y-2">
                {subtasks.map((subtask) => (
                  <li key={subtask.id} className="flex items-start gap-2 rounded-xl border border-line p-3">
                    <Button
                      variant="ghost"
                      className="ui-icon-button shrink-0"
                      onClick={() => void handleSubtaskToggle(subtask)}
                      aria-label={`Mark ${subtask.title} as ${subtask.completed_at ? "incomplete" : "complete"}`}
                      aria-pressed={Boolean(subtask.completed_at)}
                      disabled={pending}
                    >
                      <span aria-hidden="true" className={`grid size-5 place-items-center rounded-full border ${subtask.completed_at ? "border-primary bg-primary text-white" : "border-control-line"}`}>
                        {subtask.completed_at && <Check size={13} strokeWidth={3} />}
                      </span>
                    </Button>
                    <div className="min-w-0 flex-1 py-2">
                      <p className={`font-medium wrap-anywhere ${subtask.completed_at ? "text-muted line-through" : "text-ink"}`}>{subtask.title}</p>
                      {subtask.estimated_minutes != null && <p className="text-xs text-muted">{subtask.estimated_minutes} min</p>}
                    </div>
                    <div className="flex shrink-0">
                      <Button variant="ghost" className="ui-icon-button" aria-label={`Edit ${subtask.title}`} onClick={() => openSubtaskEditor(subtask)}>
                        <Pencil size={16} aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" className="ui-icon-button text-error" aria-label={`Delete ${subtask.title}`} onClick={() => setSubtaskToDelete(subtask)}>
                        <Trash2 size={16} aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={ListTodo} title="No subtasks" description="Break the task into smaller steps or add one manually." />
            )}
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">AI breakdown</h2>
                <p className="text-sm text-muted">Review suggestions before saving them.</p>
              </div>
              <Button variant="secondary" onClick={() => void generateSuggestions()} disabled={isGenerating || subtasks.length >= 8 || pending}>
                <WandSparkles size={17} aria-hidden="true" /> {isGenerating ? "Generating…" : "Generate suggestions"}
              </Button>
            </div>
            {subtasks.length >= 8 && <p className="mt-3 text-sm text-warning">The eight-subtask capacity is full.</p>}
            {suggestions.length > 0 && (
              <div className="mt-4 space-y-3">
                {suggestions.map((suggestion, index) => (
                  <label key={`${suggestion.title}-${index}`} className="flex min-h-11 items-center gap-3 rounded-xl border border-line p-3">
                    <input
                      type="checkbox"
                      checked={selectedSuggestions.has(index)}
                      onChange={(event) => setSelectedSuggestions((current) => {
                        const next = new Set(current);
                        if (event.target.checked) next.add(index);
                        else next.delete(index);
                        return next;
                      })}
                    />
                    <span className="min-w-0 flex-1 font-medium wrap-anywhere">{suggestion.title}</span>
                    {suggestion.estimated_minutes != null && <span className="text-xs text-muted">{suggestion.estimated_minutes} min</span>}
                  </label>
                ))}
                <Button onClick={() => void appendSuggestions()} disabled={!selectedSuggestions.size || pending}>
                  Append selected
                </Button>
              </div>
            )}
          </Card>

          <Card as="section" aria-labelledby="scheduled-work" className="space-y-3 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="scheduled-work" className="text-lg font-bold">Scheduled work</h2>
              <Button ref={scheduleButton} variant="secondary" onClick={() => openScheduleEditor({ task })}>
                <CalendarDays size={17} aria-hidden="true" /> Schedule session
              </Button>
            </div>
            {scheduleNotice && <Feedback tone="success">{scheduleNotice}</Feedback>}
            {scheduleError && <ErrorState onRetry={() => void refreshSchedules()}>{scheduleError}</ErrorState>}
            {isLoadingSchedules && !linkedBlocks.length && <LoadingState>Loading scheduled work…</LoadingState>}
            {linkedBlocks.length > 0 && (
              <ul className="space-y-2">
                {linkedBlocks.map((block) => (
                  <li key={block.id} className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl border border-line p-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium wrap-anywhere">{block.title}</p>
                      <p className="text-muted"><time dateTime={block.date}>{block.date}</time> · {interval(block)}</p>
                    </div>
                    <Button variant="ghost" aria-label={`Edit session ${block.title}, ${block.date}, ${interval(block)}`}
                      onClick={(event) => openScheduleEditor({ block, trigger: event.currentTarget })}>
                      <Pencil size={16} aria-hidden="true" /> Edit
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {!linkedBlocks.length && !isLoadingSchedules && !scheduleError && (
              <p className="text-sm text-muted">No calendar blocks are linked to this task yet.</p>
            )}
            <ButtonLink variant="ghost" to="/calendar">Open calendar</ButtonLink>
          </Card>

          <div className="flex justify-end">
            <Button variant="danger" onClick={() => setTaskToDelete(true)} disabled={pending}>
              <Trash2 size={17} aria-hidden="true" /> Delete task
            </Button>
          </div>
        </div>
      )}

      <ScheduleDialog open={Boolean(scheduleEditor)} task={scheduleEditor?.task} block={scheduleEditor?.block}
        onClose={() => setScheduleEditor(null)} onSaved={handleScheduleSaved} />
      <AddTaskModal isOpen={editingTask} onClose={() => setEditingTask(false)} onSubmit={handleTaskSubmit} initialData={task || null} />
      <SubtaskModal
        key={subtaskModal?.id || "new-subtask"}
        subtask={subtaskModal}
        onClose={() => {
          setActionError("");
          setSubtaskModal(null);
        }}
        onSubmit={handleSubtaskSubmit}
        pending={pending}
        actionError={actionError}
      />
      <ConfirmDialog
        open={Boolean(subtaskToDelete)}
        title="Delete subtask?"
        description={subtaskToDelete ? `“${subtaskToDelete.title}” will be removed.` : undefined}
        onClose={() => setSubtaskToDelete(null)}
        onConfirm={() => void handleDeleteSubtask()}
        confirmLabel="Delete subtask"
        destructive
      />
      <ConfirmDialog
        open={taskToDelete}
        title="Delete task?"
        description={task ? `“${task.title}” and its subtasks will be removed.` : undefined}
        onClose={() => setTaskToDelete(false)}
        onConfirm={() => void handleDeleteTask()}
        confirmLabel="Delete task"
        destructive
      />
    </PageContainer>
  );
}
