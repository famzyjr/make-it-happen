
import { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Search,
  ListTodo,
  Inbox,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Circle,
  PlayCircle,
  PauseCircle,
  RefreshCw,
  Maximize,
  Minimize,
  Pencil,
  Trash2,
  Clock3,
  CalendarDays,
  X,
} from "lucide-react";

import { useTasks } from "../../context/TaskContext";
import { useSchedule } from "../../context/ScheduleContext";
import { useAuth } from "../../context/AuthContext";
import { isSessionCurrent } from "../../services/sessionUtils";
import AddTaskModal from "../tasks/AddTaskModal";
import CapturePage from "../../pages/CapturePage";
import ScheduleDialog from "../planner/ScheduleDialog";
import { byStart, humanDate, interval } from "../planner/calendarDates";
import { Button } from "../ui/Primitives";

const categoryColors = {
  Education: "bg-violet-500",
  Project: "bg-blue-500",
  Personal: "bg-amber-500",
  Work: "bg-emerald-500",
  default: "bg-slate-400",
};

function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  return [hours, minutes, remainingSeconds]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

export default function TasksPanel({ onScheduleSaved }) {
  const { session } = useAuth();
  const {
    tasks,
    addTask,
    updateTask,
    deleteTask,
    toggleTask,
  } = useTasks();

  const {
    scheduleBlocks,
    refreshSchedules,
  } = useSchedule();

  const [activePanel, setActivePanel] = useState("tasks");

  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);

  const [isFreeTimeOpen, setIsFreeTimeOpen] = useState(true);
  const [isCompletedOpen, setIsCompletedOpen] = useState(false);

  const [expandedTaskId, setExpandedTaskId] = useState(null);
  const [areAllExpanded, setAreAllExpanded] = useState(false);

  const [scheduleEditor, setScheduleEditor] = useState(null);

  const [timer, setTimer] = useState({
    taskId: null,
    startedAt: null,
    elapsedSeconds: 0,
  });

  const [currentTime, setCurrentTime] = useState(() => Date.now());

  useEffect(() => {
    if (!timer.startedAt) return;

    const interval = window.setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);

    return () => window.clearInterval(interval);
  }, [timer.startedAt]);

  const visibleTasks = useMemo(() => {
    const query = search.trim().toLowerCase();

    return tasks.filter((task) => {
      return (
        !query ||
        task.title?.toLowerCase().includes(query) ||
        task.description?.toLowerCase().includes(query) ||
        task.category?.toLowerCase().includes(query)
      );
    });
  }, [tasks, search]);

  const activeTasks = visibleTasks.filter(
    (task) =>
      task.status === "Pending" ||
      task.status === "In progress"
  );

  const completedTasks = visibleTasks.filter(
    (task) => task.status === "Completed"
  );

  function openCreateModal() {
    setEditingTask(null);
    setIsModalOpen(true);
  }

  function openEditModal(task) {
    setEditingTask(task);
    setIsModalOpen(true);
  }

  async function handleSubmit(values) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession)) return;

    if (editingTask) {
      await updateTask(editingTask.id, values);
    } else {
      await addTask(values);
    }

    if (isSessionCurrent(requestSession)) handleCloseModal();
  }

  function handleCloseModal() {
    setIsModalOpen(false);
    setEditingTask(null);
  }

  async function handleDelete(id) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession)) return;
    if (!window.confirm("Are you sure you want to delete this task?")) return;

    try {
      await deleteTask(id);
      if (!isSessionCurrent(requestSession)) return;
      await refreshSchedules();
      if (!isSessionCurrent(requestSession)) return;

      if (timer.taskId === id) {
        setTimer({
          taskId: null,
          startedAt: null,
          elapsedSeconds: 0,
        });
      }

      if (expandedTaskId === id) {
        setExpandedTaskId(null);
      }
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        window.alert(error.message || "Unable to delete this task.");
      }
    }
  }

  function handleToggleTask(task) {
    const requestSession = session;
    void toggleTask(task.id).catch((error) => {
      if (isSessionCurrent(requestSession)) {
        window.alert(error.message || "Unable to update this task.");
      }
    });

    if (task.status !== "Completed" && timer.taskId === task.id) {
      setTimer({
        taskId: null,
        startedAt: null,
        elapsedSeconds: 0,
      });
    }
  }

  function handleStartTask(task) {
    if (timer.taskId === task.id) {
      const elapsed =
        timer.elapsedSeconds +
        (timer.startedAt
          ? Math.floor((Date.now() - timer.startedAt) / 1000)
          : 0);

      setTimer({
        taskId: task.id,
        startedAt: null,
        elapsedSeconds: elapsed,
      });

      return;
    }

    setTimer({
      taskId: task.id,
      startedAt: Date.now(),
      elapsedSeconds: 0,
    });

    if (task.status === "Pending") {
      const requestSession = session;
      void updateTask(task.id, {
        status: "In progress",
      }).catch((error) => {
        if (isSessionCurrent(requestSession)) {
          window.alert(error.message || "Unable to update this task.");
        }
      });
    }
  }

  function getTaskElapsedTime(taskId) {
    if (timer.taskId !== taskId) return 0;

    const runningSeconds = timer.startedAt
      ? Math.floor((currentTime - timer.startedAt) / 1000)
      : 0;

    return timer.elapsedSeconds + runningSeconds;
  }

  function toggleTaskDetails(taskId) {
    setAreAllExpanded(false);

    setExpandedTaskId((current) =>
      current === taskId ? null : taskId
    );
  }

  function resetTaskView() {
    setSearch("");
    setExpandedTaskId(null);
    setAreAllExpanded(false);
  }

  const focusStyle =
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600";

  return (
    <section className="flex h-full min-h-0 flex-col overflow-hidden bg-slate-50">
      {/* PANEL HEADER */}
      <header className="flex h-[58px] shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3">
        <div
          className="flex items-center gap-1"
          aria-label="Panel navigation"
        >
          <button
            type="button"
            onClick={() => setActivePanel("tasks")}
            aria-pressed={activePanel === "tasks"}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${focusStyle} ${
              activePanel === "tasks"
                ? "bg-emerald-50 text-emerald-700"
                : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            }`}
          >
            <ListTodo size={16} aria-hidden="true" />
            Tasks
          </button>

          <button
            type="button"
            onClick={() => setActivePanel("capture")}
            aria-pressed={activePanel === "capture"}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${focusStyle} ${
              activePanel === "capture"
                ? "bg-emerald-50 text-emerald-700"
                : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            }`}
          >
            <Inbox size={16} aria-hidden="true" />
            Capture
          </button>
        </div>

        <span className="rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-semibold text-emerald-700">
          Beta
        </span>
      </header>

      {/* TASKS PANEL */}
      {activePanel === "tasks" ? (
        <>
          {/* SEARCH */}
          <div className="shrink-0 border-b border-slate-100 bg-white p-3">
            <label className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2.5 transition focus-within:border-emerald-400 focus-within:ring-2 focus-within:ring-emerald-100">
              <Search
                size={17}
                className="shrink-0 text-emerald-600"
                aria-hidden="true"
              />

              <span className="sr-only">Search tasks</span>

              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search Tasks..."
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400"
              />

              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </label>
          </div>

          {/* TASK CONTENT */}
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {/* FREE TIME SECTION */}
            <section
              aria-labelledby="free-time-heading"
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
            >
              <button
                type="button"
                onClick={() => setIsFreeTimeOpen((current) => !current)}
                aria-expanded={isFreeTimeOpen}
                aria-controls="free-time-tasks"
                className={`flex w-full items-center justify-between px-3 py-3 text-left hover:bg-slate-50 ${focusStyle}`}
              >
                <div>
                  <p className="text-[11px] text-slate-500">
                    Now:
                  </p>

                  <h3
                    id="free-time-heading"
                    className="mt-0.5 flex items-center gap-2 text-sm font-bold text-slate-900"
                  >
                    Free time

                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                      {activeTasks.length}
                    </span>
                  </h3>
                </div>

                {isFreeTimeOpen ? (
                  <ChevronUp
                    size={17}
                    className="text-slate-500"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronDown
                    size={17}
                    className="text-slate-500"
                    aria-hidden="true"
                  />
                )}
              </button>

              {isFreeTimeOpen && (
                <div
                  id="free-time-tasks"
                  className="border-t border-slate-100"
                >
                  {activeTasks.length > 0 ? (
                    activeTasks.map((task) => {
                      const expanded =
                        areAllExpanded ||
                        expandedTaskId === task.id;

                      const isRunning =
                        timer.taskId === task.id &&
                        Boolean(timer.startedAt);

                      const elapsed = getTaskElapsedTime(task.id);

                      const categoryColor =
                        categoryColors[task.category] ||
                        categoryColors.default;

                      const scheduled = scheduleBlocks.filter((block) => block.taskId === task.id).sort(byStart);

                      return (
                        <article
                          key={task.id}
                          className="border-b border-slate-100 last:border-b-0"
                        >
                          <div className="p-3">
                            <div className="flex items-start gap-2">
                              <span
                                className={`mt-1.5 size-2.5 shrink-0 rounded-sm ${categoryColor}`}
                                aria-hidden="true"
                              />

                              <div className="min-w-0 flex-1">
                                <h4 className="truncate text-xs font-medium text-slate-800">
                                  {task.title}
                                </h4>

                                <div className="mt-1 flex items-center gap-2">
                                  <span className="text-[10px] text-slate-400">
                                    {task.category || "General"}
                                  </span>

                                  {task.priority && (
                                    <>
                                      <span className="text-slate-300">
                                        ·
                                      </span>

                                      <span className="text-[10px] text-slate-400">
                                        {task.priority} priority
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div
                                className="flex shrink-0 items-center gap-1 text-emerald-600"
                                title={
                                  isRunning
                                    ? "Task timer running"
                                    : "Task timer stopped"
                                }
                              >
                                {isRunning ? (
                                  <span className="size-2 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none" />
                                ) : (
                                  <Clock3 size={14} aria-hidden="true" />
                                )}
                              </div>
                            </div>

                            <div className="ml-5 mt-1.5">
                              <p
                                className={`text-[11px] leading-5 text-slate-500 ${
                                  expanded ? "" : "line-clamp-1"
                                }`}
                              >
                                {task.description || "No description added."}
                              </p>

                              <button
                                type="button"
                                onClick={() => toggleTaskDetails(task.id)}
                                aria-expanded={expanded}
                                className={`mt-1 text-[11px] font-medium text-emerald-700 hover:text-emerald-800 ${focusStyle}`}
                              >
                                {expanded ? "Show less" : "Show more"}
                              </button>
                            </div>

                            {expanded && (
                              <div className="ml-5 mt-3 space-y-3">
                                {task.estimatedMinutes && (
                                  <p className="text-[11px] text-slate-500">
                                    Estimated time: {task.estimatedMinutes} minutes
                                  </p>
                                )}

                                {scheduled.length > 0 && (
                                  <ul className="space-y-1" aria-label="Scheduled work sessions">
                                    {scheduled.map((block) => (
                                      <li key={block.id}>
                                        <Button variant="secondary" className="text-left"
                                          onClick={() => setScheduleEditor({ block })}>
                                          {humanDate(block.date)} · {interval(block)}
                                        </Button>
                                      </li>
                                    ))}
                                  </ul>
                                )}

                                {elapsed > 0 && (
                                  <p className="font-mono text-xs font-semibold text-emerald-700">
                                    Time tracked: {formatDuration(elapsed)}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(task)}
                                    className={`inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-emerald-700 ${focusStyle}`}
                                  >
                                    <Pencil size={12} aria-hidden="true" />
                                    Edit
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDelete(task.id)}
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-red-600"
                                  >
                                    <Trash2 size={12} aria-hidden="true" />
                                    Delete
                                  </button>
                                </div>
                              </div>
                            )}

                            <div className="ml-5 mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                              <button
                                type="button"
                                onClick={() => handleToggleTask(task)}
                                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600"
                              >
                                <CheckCircle2 size={15} aria-hidden="true" />
                                Mark Done
                              </button>

                              <Button variant="ghost" onClick={() => setScheduleEditor({ task })}>
                                <CalendarDays size={15} aria-hidden="true" />
                                Schedule session
                              </Button>

                              <button
                                type="button"
                                onClick={() => handleStartTask(task)}
                                aria-pressed={isRunning}
                                className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${focusStyle} ${
                                  isRunning
                                    ? "text-emerald-700"
                                    : "text-slate-600 hover:text-emerald-700"
                                }`}
                              >
                                {isRunning ? (
                                  <PauseCircle size={15} aria-hidden="true" />
                                ) : (
                                  <PlayCircle size={15} aria-hidden="true" />
                                )}

                                {isRunning
                                  ? "Pause Task"
                                  : timer.taskId === task.id
                                    ? "Resume Task"
                                    : "Start Task"}
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  ) : (
                    <div className="px-4 py-7 text-center">
                      <CheckCircle2
                        size={22}
                        className="mx-auto text-emerald-500"
                        aria-hidden="true"
                      />

                      <p className="mt-2 text-xs font-semibold text-slate-700">
                        No active tasks
                      </p>

                      <p className="mt-1 text-[11px] text-slate-400">
                        You're all caught up!
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2">
                <button
                  type="button"
                  onClick={resetTaskView}
                  title="Reset task view"
                  aria-label="Reset task view"
                  className={`rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-emerald-700 ${focusStyle}`}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAreAllExpanded((current) => !current);
                    setExpandedTaskId(null);
                    setIsFreeTimeOpen(true);
                  }}
                  title={areAllExpanded ? "Collapse tasks" : "Expand tasks"}
                  aria-label={areAllExpanded ? "Collapse tasks" : "Expand tasks"}
                  className={`rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-emerald-700 ${focusStyle}`}
                >
                  {areAllExpanded ? (
                    <Minimize size={15} aria-hidden="true" />
                  ) : (
                    <Maximize size={15} aria-hidden="true" />
                  )}
                </button>
              </div>
            </section>

            {/* COMPLETED TASKS */}
            <section className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => setIsCompletedOpen((current) => !current)}
                aria-expanded={isCompletedOpen}
                className={`flex w-full items-center justify-between px-3 py-3 text-left hover:bg-slate-50 ${focusStyle}`}
              >
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-slate-700">
                    Completed
                  </h3>

                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    {completedTasks.length}
                  </span>
                </div>

                {isCompletedOpen ? (
                  <ChevronUp size={16} className="text-slate-400" />
                ) : (
                  <ChevronDown size={16} className="text-slate-400" />
                )}
              </button>

              {isCompletedOpen && (
                <div className="border-t border-slate-100">
                  {completedTasks.length > 0 ? (
                    completedTasks.map((task) => (
                      <article
                        key={task.id}
                        className="flex items-center gap-2 border-b border-slate-100 p-3 last:border-0"
                      >
                        <CheckCircle2
                          size={15}
                          className="shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-slate-500 line-through">
                            {task.title}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleToggleTask(task)}
                          aria-label={`Reopen ${task.title}`}
                          title="Reopen task"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-emerald-700"
                        >
                          <Circle size={15} aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDelete(task.id)}
                          aria-label={`Delete ${task.title}`}
                          title="Delete task"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </article>
                    ))
                  ) : (
                    <p className="px-3 py-5 text-center text-[11px] text-slate-400">
                      No completed tasks yet.
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* SEARCH EMPTY STATE */}
            {visibleTasks.length === 0 && (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center">
                <ListTodo
                  size={25}
                  className="mx-auto text-slate-400"
                  aria-hidden="true"
                />

                <p className="mt-2 text-xs font-semibold text-slate-700">
                  No tasks found
                </p>

                <p className="mt-1 text-[11px] text-slate-400">
                  Try another search or create a task.
                </p>
              </div>
            )}
          </div>

          {/* ADD TASK BUTTON */}
          <div className="shrink-0 border-t border-slate-200 bg-white p-3">
            <button
              type="button"
              onClick={openCreateModal}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 motion-reduce:transition-none"
            >
              <Plus size={16} aria-hidden="true" />
              Add a task
            </button>
          </div>
        </>
      ) : (
        /* CAPTURE PANEL */
        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50">
          <CapturePage embedded />
        </div>
      )}

      <ScheduleDialog open={Boolean(scheduleEditor)} task={scheduleEditor?.task} block={scheduleEditor?.block}
        onClose={() => setScheduleEditor(null)} onSaved={onScheduleSaved} />

      {/* ADD / EDIT TASK MODAL */}
      <AddTaskModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        onSubmit={handleSubmit}
        initialData={editingTask}
      />
    </section>
  );
}
