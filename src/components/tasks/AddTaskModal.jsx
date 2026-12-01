
import { useEffect } from "react";
import { X } from "lucide-react";
import TaskForm from "./TaskForm";

export default function AddTaskModal({
  isOpen,
  onClose,
  onSubmit,
  initialData,
}) {
  useEffect(() => {
    if (!isOpen) return;

    function handleEscape(event) {
      if (event.key === "Escape") onClose();
    }

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-modal-title"
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h2 id="task-modal-title" className="text-xl font-bold text-gray-900">
              {initialData ? "Edit task" : "Create a new task"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Add the details so you know exactly what needs to get done.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close task form"
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-bg-brand-500"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <TaskForm
          key={initialData?.id || "new-task"}
          initialData={initialData}
          onSubmit={onSubmit}
          onCancel={onClose}
        />
      </section>
    </div>
  );
}
