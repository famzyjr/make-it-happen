import { Check, Clock3, Pencil, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge, Button, Card } from "../ui/Primitives";

const priorityTones = { High: "error", Medium: "warning", Low: "success" };

export default function TaskCard({ task, onToggle, onEdit, onDelete, pending = false }) {
  const isCompleted = task.status === "Completed";
  const subtasks = task.subtasks || [];
  const completedCount = subtasks.filter((subtask) => subtask.completed_at).length;
  const progress = subtasks.length ? Math.round((completedCount / subtasks.length) * 100) : 0;

  return (
    <Card as="article" className="flex flex-wrap items-start gap-2 p-3 sm:items-center sm:gap-3 sm:p-4">
      <Button
        variant="ghost"
        className="ui-icon-button"
        onClick={() => onToggle(task.id)}
        aria-label={`Mark ${task.title} as ${isCompleted ? "pending" : "completed"}`}
        aria-pressed={isCompleted}
        disabled={pending}
      >
        <span aria-hidden="true" className={`grid size-5 place-items-center rounded-full border ${isCompleted ? "border-primary bg-primary text-white" : "border-control-line"}`}>
          {isCompleted && <Check size={13} strokeWidth={3} />}
        </span>
      </Button>

      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">
          <Link
            to={`/tasks/${encodeURIComponent(task.id)}`}
            className={`inline-flex min-h-11 items-center wrap-anywhere hover:underline ${isCompleted ? "text-muted line-through" : "text-ink"}`}
          >
            {task.title}
          </Link>
        </h2>
        {task.description && <p className="line-clamp-2 text-sm wrap-anywhere text-muted">{task.description}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Badge>{task.category}</Badge>
          <Badge tone={priorityTones[task.priority]}>{task.priority} priority</Badge>
          {task.dueDate && (
            <span className="flex items-center gap-1 text-xs text-muted">
              <Clock3 size={14} aria-hidden="true" />
              <time dateTime={task.dueDate}>{task.dueDate}</time>
            </span>
          )}
          {task.estimatedMinutes !== "" && task.estimatedMinutes != null && (
            <span className="flex items-center gap-1 text-xs text-muted">
              <Clock3 size={14} aria-hidden="true" /> {task.estimatedMinutes} min
            </span>
          )}
          {subtasks.length > 0 && (
            <span className="text-xs font-medium text-muted">{completedCount}/{subtasks.length} subtasks · {progress}%</span>
          )}
        </div>
      </div>

      <div className="ml-auto flex shrink-0 gap-1">
        <Button variant="ghost" className="ui-icon-button" aria-label={`Edit ${task.title}`} onClick={() => onEdit(task)}>
          <Pencil size={17} aria-hidden="true" />
        </Button>
        <Button variant="ghost" className="ui-icon-button text-error" aria-label={`Delete ${task.title}`} onClick={() => onDelete(task)}>
          <Trash2 size={17} aria-hidden="true" />
        </Button>
      </div>
    </Card>
  );
}
