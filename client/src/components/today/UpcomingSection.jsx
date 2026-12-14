import { useMemo } from "react";
import { CalendarDays, Clock3 } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState, ErrorState, LoadingState } from "../ui/Feedback";
import { Badge, ButtonLink, Card } from "../ui/Primitives";
import { useTasks } from "../../context/TaskContext";
import { useSchedule } from "../../context/ScheduleContext";
import {
  getTodaysBlocks,
  getUpcomingDeadlines,
  resolveBlockTitle,
} from "./todayStats";
import { resolveUserTimezone, todayDateString } from "./timezone";

const deadlineTones = { overdue: "error", today: "warning", tomorrow: "info", upcoming: "neutral" };

function taskPath(taskId) {
  return `/tasks/${encodeURIComponent(taskId)}`;
}

export default function UpcomingSection({ className = "" }) {
  const { tasks, isTasksLoading, taskError, refreshTasks } = useTasks();
  const { scheduleBlocks, isLoadingSchedules, scheduleError, refreshSchedules } = useSchedule();
  const today = useMemo(() => todayDateString(resolveUserTimezone()), []);
  const deadlines = useMemo(() => getUpcomingDeadlines(tasks, today), [tasks, today]);
  const todaysBlocks = useMemo(() => getTodaysBlocks(scheduleBlocks, today), [scheduleBlocks, today]);

  return (
    <section aria-labelledby="today-upcoming-heading" className={className}>
      <div className="mb-3">
        <h2 id="today-upcoming-heading" className="text-lg font-bold text-ink">Upcoming work</h2>
        <p className="ui-description mt-1">Deadlines ahead and time you have set aside today.</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-3">
          <h3 className="font-semibold text-ink">Upcoming deadlines</h3>
          {isTasksLoading && <LoadingState>Loading deadlines…</LoadingState>}
          {!isTasksLoading && taskError && (
            <ErrorState onRetry={() => void refreshTasks()}>{taskError}</ErrorState>
          )}
          {!isTasksLoading && !taskError && deadlines.length === 0 && (
            <EmptyState
              icon={Clock3}
              title="No upcoming deadlines"
              description="Open tasks with due dates will appear here."
              action={<ButtonLink variant="secondary" to="/tasks">View My Tasks</ButtonLink>}
            />
          )}
          {!isTasksLoading && !taskError && deadlines.length > 0 && (
            <Card as="ul" className="divide-y divide-line">
              {deadlines.map(({ task, dueDate, relation, label }) => (
                <li key={task.id} className="flex items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium wrap-anywhere text-ink">
                      <Link to={taskPath(task.id)} className="inline-flex min-h-11 items-center hover:underline">
                        {task.title}
                      </Link>
                    </p>
                    <p className="text-xs text-muted">
                      <time dateTime={dueDate}>{dueDate}</time>
                    </p>
                  </div>
                  <Badge tone={deadlineTones[relation]}>{label}</Badge>
                </li>
              ))}
            </Card>
          )}
        </div>

        <div className="space-y-3">
          <h3 className="font-semibold text-ink">Today&apos;s schedule</h3>
          {isLoadingSchedules && <LoadingState>Loading today&apos;s blocks…</LoadingState>}
          {!isLoadingSchedules && scheduleError && (
            <ErrorState onRetry={() => void refreshSchedules()}>{scheduleError}</ErrorState>
          )}
          {!isLoadingSchedules && !scheduleError && todaysBlocks.length === 0 && (
            <EmptyState
              icon={CalendarDays}
              title="Nothing scheduled today"
              description="Plan time for your work in the calendar."
              action={<ButtonLink variant="secondary" to="/calendar">Open Calendar</ButtonLink>}
            />
          )}
          {!isLoadingSchedules && !scheduleError && todaysBlocks.length > 0 && (
            <Card as="ul" className="divide-y divide-line">
              {todaysBlocks.map((block) => {
                const { title, taskId } = resolveBlockTitle(block, tasks);
                return (
                  <li key={block.id} className="flex items-center gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium wrap-anywhere text-ink">
                        {taskId ? (
                          <Link to={taskPath(taskId)} className="inline-flex min-h-11 items-center hover:underline">
                            {title}
                          </Link>
                        ) : (
                          title
                        )}
                      </p>
                      <p className="text-xs text-muted">
                        <time dateTime={`${block.date}T${block.startTime}`}>{block.startTime}</time>
                        {" – "}
                        <time dateTime={`${block.date}T${block.endTime}`}>{block.endTime}</time>
                      </p>
                    </div>
                    {taskId && <Badge tone="info">Linked task</Badge>}
                  </li>
                );
              })}
            </Card>
          )}
        </div>
      </div>
    </section>
  );
}
