
import { Check, Clock3, Pencil, Trash2 } from "lucide-react";

const priorityStyles = {
  High: "bg-red-50 text-red-700",
  Medium: "bg-amber-50 text-amber-700",
  Low: "bg-green-50 text-green-700",
};

export default function TaskCard({
  task,
  onToggle,
  onEdit,
  onDelete,
}) {
  const isCompleted = task.status === "Completed";

  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-gray-100 bg-white p-4 transition hover:border-indigo-100 sm:flex-row sm:items-center sm:justify-between motion-reduce:transition-none">
      <div className="flex min-w-0 items-start gap-3">
        <button
          type="button"
          onClick={() => onToggle(task.id)}
          aria-label={
            isCompleted
              ? `Mark ${task.title} as pending`
              : `Mark ${task.title} as completed`
          }
          aria-pressed={isCompleted}
          className={`mt-1 flex size-6 shrink-0 items-center justify-center rounded-full border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
            isCompleted
              ? "border-indigo-600 bg-brand-500 text-white"
              : "border-gray-300 text-transparent hover:border-indigo-500"
          }`}
        >
          {isCompleted && <Check size={14} aria-hidden="true" />}
        </button>

        <div className="min-w-0">
          <h3
            className={`break-words font-semibold ${
              isCompleted ? "text-gray-400 line-through" : "text-gray-900"
            }`}
          >
            {task.title}
          </h3>

          {task.description && (
            <p className="mt-1 line-clamp-2 text-sm text-gray-500">
              {task.description}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-gray-100 px-3 py-1 text-gray-600">
              {task.category}
            </span>

            <span className={`rounded-full px-3 py-1 ${priorityStyles[task.priority]}`}>
              {task.priority} priority
            </span>

            {task.dueDate && (
              <span className="flex items-center gap-1 text-gray-500">
                <Clock3 size={13} aria-hidden="true" />
                {task.dueDate}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
        <button
          type="button"
          onClick={() => onEdit(task)}
          aria-label={`Edit ${task.title}`}
          className="rounded-lg p-2 text-gray-500 hover:bg-indigo-50 hover:text-indigo-600 focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <Pencil size={17} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onDelete(task.id)}
          aria-label={`Delete ${task.title}`}
          className="rounded-lg p-2 text-gray-500 hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-red-600"
        >
          <Trash2 size={17} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
