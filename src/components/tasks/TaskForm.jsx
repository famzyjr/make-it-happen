
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

const taskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Task title must contain at least 2 characters")
    .max(100, "Task title is too long"),
  description: z.string().max(500, "Description is too long"),
  category: z.string().min(1, "Choose a category"),
  priority: z.enum(["Low", "Medium", "High"]),
  dueDate: z.string(),
  estimatedMinutes: z.string().min(1, "Choose an estimated time"),
});

const defaultValues = {
  title: "",
  description: "",
  category: "Personal",
  priority: "Medium",
  dueDate: "",
  estimatedMinutes: "30",
};

const inputClass =
  "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-indigo-500/20";

const labelClass = "mb-2 block text-sm font-medium text-gray-700";

export default function TaskForm({
  initialData,
  onSubmit,
  onCancel,
}) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(taskSchema),
    defaultValues: initialData || defaultValues,
  });

  function submitForm(values) {
    onSubmit(values);
  }

  return (
    <form onSubmit={handleSubmit(submitForm)} className="space-y-5">
      <div>
        <label htmlFor="task-title" className={labelClass}>
          Task title *
        </label>
        <input
          id="task-title"
          {...register("title")}
          placeholder="e.g. Study BCH 205"
          className={inputClass}
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? "task-title-error" : undefined}
        />
        {errors.title && (
          <p id="task-title-error" role="alert" className="mt-1 text-sm text-red-600">
            {errors.title.message}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="task-description" className={labelClass}>
          Description
        </label>
        <textarea
          id="task-description"
          {...register("description")}
          placeholder="Add more details about this task..."
          rows={3}
          className={inputClass}
        />
        {errors.description && (
          <p role="alert" className="mt-1 text-sm text-red-600">
            {errors.description.message}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="task-category" className={labelClass}>
            Category
          </label>
          <select
            id="task-category"
            {...register("category")}
            className={inputClass}
          >
            <option value="Personal">Personal</option>
            <option value="Education">Education</option>
            <option value="Work">Work</option>
            <option value="Project">Project</option>
            <option value="Other">Other</option>
          </select>
        </div>

        <div>
          <label htmlFor="task-priority" className={labelClass}>
            Priority
          </label>
          <select
            id="task-priority"
            {...register("priority")}
            className={inputClass}
          >
            <option value="Low">Low</option>
            <option value="Medium">Medium</option>
            <option value="High">High</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="task-date" className={labelClass}>
            Due date
          </label>
          <input
            id="task-date"
            type="date"
            {...register("dueDate")}
            min={new Date().toISOString().split("T")[0]}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="task-time" className={labelClass}>
            Estimated time
          </label>
          <select
            id="task-time"
            {...register("estimatedMinutes")}
            className={inputClass}
          >
            <option value="15">15 minutes</option>
            <option value="30">30 minutes</option>
            <option value="60">1 hour</option>
            <option value="120">2 hours</option>
            <option value="custom">More than 2 hours</option>
          </select>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-gray-100 pt-5 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-medium text-gray-700 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          Cancel
        </button>

        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-xl bg-brand-500 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bg-brand-500 disabled:opacity-60"
        >
          {initialData ? "Save changes" : "Create task"}
        </button>
      </div>
    </form>
  );
}
