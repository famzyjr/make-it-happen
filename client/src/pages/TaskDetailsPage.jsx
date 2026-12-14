import { ArrowLeft, ListTodo } from "lucide-react";
import { useParams } from "react-router-dom";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/Feedback";
import { PageContainer, PageHeader } from "../components/ui/Page";
import { Badge, ButtonLink, Card } from "../components/ui/Primitives";
import { useTasks } from "../context/TaskContext";

export default function TaskDetailsPage() {
  const { id } = useParams();
  const { tasks, isTasksLoading, taskError, refreshTasks } = useTasks();
  const task = tasks.find((item) => item.id === id);

  return (
    <PageContainer width="narrow">
      <ButtonLink to="/tasks" variant="ghost" className="-ml-3 mb-3">
        <ArrowLeft size={18} aria-hidden="true" /> Back to My Tasks
      </ButtonLink>
      <PageHeader title={task?.title || "Task details"} />

      {isTasksLoading && <LoadingState>Loading your tasks…</LoadingState>}
      {taskError && <ErrorState onRetry={() => void refreshTasks()}>{taskError}</ErrorState>}
      {!isTasksLoading && !taskError && !task && (
        <EmptyState icon={ListTodo} title="Task unavailable" description="Check My Tasks for your current tasks." />
      )}
      {task && (
        <Card className="space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap gap-2">
            <Badge tone={task.status === "Completed" ? "success" : "neutral"}>{task.status}</Badge>
            <Badge>{task.category}</Badge>
            <Badge>{task.priority} priority</Badge>
          </div>
          {task.description && <p className="whitespace-pre-wrap wrap-anywhere">{task.description}</p>}
          {task.dueDate && <p className="text-sm text-muted">Due <time dateTime={task.dueDate}>{task.dueDate}</time></p>}
        </Card>
      )}
    </PageContainer>
  );
}
