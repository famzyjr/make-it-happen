import { ChartColumn, ListTodo } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "../ui/Feedback";
import { ButtonLink, Card } from "../ui/Primitives";
import { useTasks } from "../../context/TaskContext";
import { computeProgress } from "./todayStats";

export default function ProgressSection({ className = "" }) {
  const { tasks, isTasksLoading, taskError, refreshTasks } = useTasks();
  const progress = computeProgress(tasks);
  const taskShare = progress.totalTasks === 0
    ? 0
    : Math.round((progress.completedTasks / progress.totalTasks) * 100);

  return (
    <section aria-labelledby="today-progress-heading" className={className}>
      <div className="mb-3">
        <h2 id="today-progress-heading" className="text-lg font-bold text-ink">Progress</h2>
        <p className="ui-description mt-1">How your saved work is shaping up.</p>
      </div>

      {isTasksLoading && <LoadingState>Loading progress…</LoadingState>}
      {!isTasksLoading && taskError && (
        <ErrorState onRetry={() => void refreshTasks()}>{taskError}</ErrorState>
      )}
      {!isTasksLoading && !taskError && progress.totalTasks === 0 && (
        <EmptyState
          icon={ListTodo}
          title="No tasks to measure yet"
          description="Add a task to start tracking your progress."
          action={<ButtonLink variant="secondary" to="/tasks">Go to My Tasks</ButtonLink>}
        />
      )}
      {!isTasksLoading && !taskError && progress.totalTasks > 0 && (
        <Card className="space-y-5 p-5">
          <div className="flex items-center gap-3">
            <span className="ui-icon-tile"><ChartColumn size={21} aria-hidden="true" /></span>
            <p className="text-sm text-muted">
              <span className="font-bold text-ink">{progress.completedTasks} of {progress.totalTasks}</span> tasks completed
            </p>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-soft-green"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.totalTasks}
            aria-valuenow={progress.completedTasks}
            aria-label={`${progress.completedTasks} of ${progress.totalTasks} tasks completed`}
          >
            <div className="h-full rounded-full bg-primary" style={{ width: `${taskShare}%` }} />
          </div>
          <dl className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl bg-page px-2 py-3">
              <dt className="text-xs font-medium text-muted">Open tasks</dt>
              <dd className="mt-1 text-2xl font-bold text-ink">{progress.openTasks}</dd>
            </div>
            <div className="rounded-xl bg-page px-2 py-3">
              <dt className="text-xs font-medium text-muted">Completed, all time</dt>
              <dd className="mt-1 text-2xl font-bold text-ink">{progress.completedTasks}</dd>
            </div>
          </dl>
          <p className="text-center text-sm text-muted">
            <span className="font-bold text-ink">{progress.completedSubtasks} of {progress.totalSubtasks}</span> subtasks done
          </p>
        </Card>
      )}
    </section>
  );
}
