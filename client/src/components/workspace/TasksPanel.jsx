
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
  LoaderCircle,
} from "lucide-react";

import { useTasks } from "../../context/TaskContext";
import { useSchedule } from "../../context/ScheduleContext";
import { useAuth } from "../../context/AuthContext";
import { isSessionCurrent } from "../../services/sessionUtils";
import AddTaskModal from "../tasks/AddTaskModal";
import CapturePage from "../../pages/CapturePage";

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

function getTodayDate() {
  const today = new Date();

  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export default function TasksPanel() {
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
    addScheduleBlock,
    updateScheduleBlock,
    deleteScheduleBlock,
  } = useSchedule();

  const [activePanel, setActivePanel] = useState("tasks");

  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);

  const [isFreeTimeOpen, setIsFreeTimeOpen] = useState(true);
  const [isCompletedOpen, setIsCompletedOpen] = useState(false);

  const [expandedTaskId, setExpandedTaskId] = useState(null);
  const [areAllExpanded, setAreAllExpanded] = useState(false);

  const [schedulingTask, setSchedulingTask] = useState(null);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const [scheduleError, setScheduleError] = useState("");

  const [scheduleForm, setScheduleForm] = useState({
    date: "",
    startTime: "09:00",
    duration: 60,
  });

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

  function getTaskSchedule(taskId) {
    return scheduleBlocks.find(
      (block) => block.taskId === taskId
    );
  }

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

    try {
      if (editingTask) {
        const existingBlock = getTaskSchedule(editingTask.id);
        await updateTask(editingTask.id, values);
        if (!isSessionCurrent(requestSession)) return;

        if (existingBlock && existingBlock.title !== values.title) {
          const result = await updateScheduleBlock(
            existingBlock.id,
            { title: values.title }
          );

          if (!isSessionCurrent(requestSession)) return;
          if (!result) {
            window.alert(
              "The task was updated, but its calendar event could not be updated. Please try again."
            );
          }
        }
      } else {
        await addTask(values);
        if (!isSessionCurrent(requestSession)) return;
      }

      setIsModalOpen(false);
      setEditingTask(null);
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        window.alert(error.message || "Unable to save this task.");
      }
    }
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
      const linkedSchedules = scheduleBlocks.filter(
        (block) => block.taskId === id
      );

      for (const block of linkedSchedules) {
        const deleted = await deleteScheduleBlock(block.id);
        if (!isSessionCurrent(requestSession)) return;

        if (!deleted) {
          window.alert(
            "The task could not be fully deleted because its calendar event could not be removed. Please try again."
          );
          return;
        }
      }

      await deleteTask(id);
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

  function openScheduleModal(task) {
    const existingBlock = getTaskSchedule(task.id);

    setSchedulingTask(task);
    setScheduleError("");

    setScheduleForm({
      date: existingBlock?.date || getTodayDate(),
      startTime: existingBlock?.startTime || "09:00",
      duration: existingBlock
        ? calculateDuration(
            existingBlock.startTime,
            existingBlock.endTime
          )
        : Number(task.estimatedMinutes) || 60,
    });
  }

  function closeScheduleModal() {
    if (isSavingSchedule) return;

    setSchedulingTask(null);
    setScheduleError("");
  }

  function calculateDuration(startTime, endTime) {
    if (!startTime || !endTime) return 60;

    const [startHours, startMinutes] = startTime
      .split(":")
      .map(Number);

    const [endHours, endMinutes] = endTime
      .split(":")
      .map(Number);

    const start = startHours * 60 + startMinutes;
    const end = endHours * 60 + endMinutes;

    return Math.max(1, end - start);
  }

  async function handleScheduleSubmit(event) {
    event.preventDefault();

    if (!schedulingTask || isSavingSchedule || !isSessionCurrent(session)) return;
    const requestSession = session;

    const duration = Number(scheduleForm.duration);

    if (
      !scheduleForm.date ||
      !scheduleForm.startTime ||
      !Number.isFinite(duration) ||
      duration < 1
    ) {
      setScheduleError(
        "Please provide a valid date, start time, and duration."
      );
      return;
    }

    const [hours, minutes] = scheduleForm.startTime
      .split(":")
      .map(Number);

    const startMinutes = hours * 60 + minutes;
    const endMinutes = startMinutes + duration;

    if (endMinutes > 1440) {
      setScheduleError(
        "This task would end after midnight. Please choose an earlier start time or shorter duration."
      );
      return;
    }

    const endHours = Math.floor(endMinutes / 60);
    const remainingMinutes = endMinutes % 60;

    const endTime = `${String(endHours).padStart(2, "0")}:${String(
      remainingMinutes
    ).padStart(2, "0")}`;

    const existingBlock = getTaskSchedule(schedulingTask.id);

    const scheduleData = {
      taskId: schedulingTask.id,
      title: schedulingTask.title,
      date: scheduleForm.date,
      startTime: scheduleForm.startTime,
      endTime,
      category: schedulingTask.category || "Personal",
      type: "task",
    };

    setIsSavingSchedule(true);
    setScheduleError("");

    try {
      const result = existingBlock
        ? await updateScheduleBlock(
            existingBlock.id,
            scheduleData
          )
        : await addScheduleBlock(scheduleData);

      if (!isSessionCurrent(requestSession)) return;
      if (!result) {
        setScheduleError(
          "Unable to save this schedule. Check for conflicts and try again."
        );
        return;
      }

      setSchedulingTask(null);
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        setScheduleError(
          error.message || "Unable to save this schedule. Please try again."
        );
      }
    } finally {
      if (isSessionCurrent(requestSession)) setIsSavingSchedule(false);
    }
  }

  const allExpanded =
    areAllExpanded ||
    (activeTasks.length > 0 &&
      activeTasks.every((task) => task.id === expandedTaskId));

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

                      const existingSchedule = getTaskSchedule(task.id);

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

                                {existingSchedule && (
                                  <div className="rounded-lg bg-emerald-50 p-2">
                                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
                                      <CalendarDays size={13} aria-hidden="true" />
                                      Scheduled
                                    </p>

                                    <p className="mt-1 text-[11px] text-emerald-700">
                                      {existingSchedule.date} · {existingSchedule.startTime} – {existingSchedule.endTime}
                                    </p>
                                  </div>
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

                              <button
                                type="button"
                                onClick={() => openScheduleModal(task)}
                                className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 hover:text-emerald-800 ${focusStyle}`}
                              >
                                <CalendarDays size={15} aria-hidden="true" />

                                {existingSchedule
                                  ? "Reschedule"
                                  : "Schedule"}
                              </button>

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
          <CapturePage />
        </div>
      )}

      {/* SCHEDULE TASK MODAL */}
      {schedulingTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeScheduleModal();
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="schedule-task-heading"
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2
                  id="schedule-task-heading"
                  className="text-lg font-bold text-slate-900"
                >
                  Schedule task
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  Add this task to your planner.
                </p>
              </div>

              <button
                type="button"
                onClick={closeScheduleModal}
                disabled={isSavingSchedule}
                aria-label="Close scheduling window"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm font-semibold text-slate-800">
              {schedulingTask.title}
            </p>

            {scheduleError && (
              <p
                className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-700"
                role="alert"
              >
                {scheduleError}
              </p>
            )}

            <form
              onSubmit={handleScheduleSubmit}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="schedule-date"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Date
                </label>

                <input
                  id="schedule-date"
                  type="date"
                  required
                  value={scheduleForm.date}
                  disabled={isSavingSchedule}
                  onChange={(event) =>
                    setScheduleForm((current) => ({
                      ...current,
                      date: event.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label
                  htmlFor="schedule-start-time"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Start time
                </label>

                <input
                  id="schedule-start-time"
                  type="time"
                  required
                  value={scheduleForm.startTime}
                  disabled={isSavingSchedule}
                  onChange={(event) =>
                    setScheduleForm((current) => ({
                      ...current,
                      startTime: event.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label
                  htmlFor="schedule-duration"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Duration (minutes)
                </label>

                <input
                  id="schedule-duration"
                  type="number"
                  min="1"
                  max="1440"
                  required
                  value={scheduleForm.duration}
                  disabled={isSavingSchedule}
                  onChange={(event) =>
                    setScheduleForm((current) => ({
                      ...current,
                      duration: event.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeScheduleModal}
                  disabled={isSavingSchedule}
                  className="flex-1 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSavingSchedule}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSavingSchedule ? (
                    <>
                      <LoaderCircle
                        size={16}
                        className="animate-spin"
                        aria-hidden="true"
                      />
                      Saving...
                    </>
                  ) : (
                    "Save schedule"
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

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
