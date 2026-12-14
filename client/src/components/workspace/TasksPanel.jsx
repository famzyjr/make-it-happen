import { useEffect, useState } from "react";
import { CalendarDays, ListTodo, PauseCircle, PlayCircle } from "lucide-react";

import { useTasks } from "../../context/TaskContext";
import { useAuth } from "../../context/AuthContext";
import { isSessionCurrent } from "../../services/sessionUtils";
import ScheduleDialog from "../planner/ScheduleDialog";
import { EmptyState, ErrorState, Feedback, LoadingState } from "../ui/Feedback";
import { Button, ButtonLink, FormControl } from "../ui/Primitives";

function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return [hours, minutes, seconds % 60].map((value) => String(value).padStart(2, "0")).join(":");
}

export default function TasksPanel({ onScheduleSaved }) {
  const { session } = useAuth();
  const { tasks, updateTask, isTasksLoading, taskError, refreshTasks } = useTasks();
  const [search, setSearch] = useState("");
  const [scheduleTask, setScheduleTask] = useState(null);
  const [timer, setTimer] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [actionError, setActionError] = useState("");

  const startedAt = timer?.startedAt;
  useEffect(() => {
    if (startedAt == null) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [startedAt]);

  const runningSeconds = startedAt == null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1000));
  const query = search.trim().toLowerCase();
  const visibleTasks = tasks.filter((task) => task.status !== "Completed" &&
    [task.title, task.description, task.category].some((value) => value?.toLowerCase().includes(query))
  );

  function toggleTimer(task, time) {
    setActionError("");
    setNow(time);
    if (timer?.taskId === task.id) {
      setTimer(startedAt == null
        ? { ...timer, startedAt: time }
        : { ...timer, startedAt: null, elapsed: timer.elapsed + Math.floor((time - startedAt) / 1000) });
      return;
    }

    setTimer({ taskId: task.id, startedAt: time, elapsed: 0 });
    if (task.status === "Pending") {
      const requestSession = session;
      void updateTask(task.id, { status: "In progress" }).catch((error) => {
        if (isSessionCurrent(requestSession)) setActionError(error.message || "Unable to update this task.");
      });
    }
  }

  return (
    <section aria-labelledby="calendar-tasks-heading" className="flex h-full min-h-0 flex-col bg-surface">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
        <h2 id="calendar-tasks-heading" className="font-bold">Active tasks</h2>
        <ButtonLink variant="ghost" to="/tasks">Open My Tasks</ButtonLink>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <FormControl type="search" label="Search active tasks" value={search}
          onChange={(event) => setSearch(event.target.value)} placeholder="Search title, description or category" />
        {actionError && <Feedback tone="error">{actionError}</Feedback>}
        {isTasksLoading ? (
          <LoadingState>Loading your tasks…</LoadingState>
        ) : taskError ? (
          <ErrorState onRetry={() => void refreshTasks()}>{taskError}</ErrorState>
        ) : visibleTasks.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {visibleTasks.map((task) => {
              const hasTimer = timer?.taskId === task.id;
              const isRunning = hasTimer && startedAt != null;
              const TimerIcon = isRunning ? PauseCircle : PlayCircle;
              return (
                <li key={task.id} className="space-y-2 p-3">
                  <ButtonLink variant="ghost" className="-ml-3 max-w-full text-left wrap-anywhere"
                    to={`/tasks/${encodeURIComponent(task.id)}`}>{task.title}</ButtonLink>
                  <p className="text-sm text-muted">{task.category} · {task.priority} priority</p>
                  {task.description && <p className="text-sm wrap-anywhere">{task.description}</p>}
                  {hasTimer && <p className="font-mono text-sm font-semibold text-primary">Time tracked {formatDuration(timer.elapsed + runningSeconds)}</p>}
                  <div className="flex flex-wrap gap-1">
                    <Button variant="secondary" onClick={() => setScheduleTask(task)}>
                      <CalendarDays size={16} aria-hidden="true" /> Schedule session
                    </Button>
                    <Button variant="ghost" onClick={() => toggleTimer(task, Date.now())}>
                      <TimerIcon size={16} aria-hidden="true" /> {isRunning ? "Pause timer" : hasTimer ? "Resume timer" : "Start timer"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={ListTodo} title={query ? "No matching tasks" : "No active tasks"}
            description={query ? "Try another search." : "Open My Tasks to see completed tasks or add a task."} />
        )}
      </div>
      <ScheduleDialog open={Boolean(scheduleTask)} task={scheduleTask}
        onClose={() => setScheduleTask(null)} onSaved={onScheduleSaved} />
    </section>
  );
}
