import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Feedback } from "../ui/Feedback";
import { Button, FormControl } from "../ui/Primitives";

const categories = ["Personal", "Education", "Work", "Project", "Other"];
const priorities = ["Low", "Medium", "High"];
const statuses = ["Pending", "In progress", "Completed"];

const taskSchema = z.object({
  title: z.string().trim().min(2, "Task title must contain at least 2 characters").max(100, "Task title is too long"),
  description: z.string().max(500, "Description is too long"),
  category: z.enum(categories),
  priority: z.enum(priorities),
  dueDate: z.string(),
  status: z.enum(statuses).optional(),
  subtasksText: z.string().optional(),
  estimatedMinutes: z.string().refine(
    (value) => value === "" || (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 1440),
    "Enter a whole number from 1 to 1,440"
  ),
});

export default function TaskForm({ initialData, onSubmit, onCancel }) {
  const estimateOptionsId = useId();
  const [submitError, setSubmitError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      title: initialData?.title || "",
      description: initialData?.description || "",
      category: initialData?.category || "Personal",
      priority: initialData?.priority || "Medium",
      dueDate: initialData?.dueDate || "",
      status: initialData?.status || "Pending",
      estimatedMinutes: initialData ? String(initialData.estimatedMinutes ?? "") : "30",
      subtasksText: "",
    },
  });

  async function submitForm(values) {
    setSubmitError("");
    try {
      const subtasks = (values.subtasksText || "")
        .split("\n")
        .map((title) => title.trim())
        .filter(Boolean)
        .slice(0, 8)
        .map((title) => ({ title, estimatedMinutes: "" }));
      await onSubmit({ ...values, ...(initialData ? {} : { subtasks }) });
    } catch (error) {
      setSubmitError(error.message || "Unable to save your task.");
    }
  }

  return (
    <form onSubmit={handleSubmit(submitForm)} noValidate className="space-y-4">
      {submitError && <Feedback tone="error">{submitError}</Feedback>}
      <FormControl label="Task title" required error={errors.title?.message} data-initial-focus {...register("title")} />
      <FormControl as="textarea" label="Description" rows={3} error={errors.description?.message} {...register("description")} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormControl as="select" label="Category" error={errors.category?.message} {...register("category")}>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </FormControl>
        <FormControl as="select" label="Priority" error={errors.priority?.message} {...register("priority")}>
          {priorities.map((priority) => <option key={priority}>{priority}</option>)}
        </FormControl>
        {initialData && (
          <FormControl as="select" label="Status" {...register("status")}>
            {statuses.map((status) => <option key={status}>{status}</option>)}
          </FormControl>
        )}
        <FormControl label="Due date" type="date" error={errors.dueDate?.message} {...register("dueDate")} />
        <FormControl
          label="Estimated minutes"
          type="number"
          min={1}
          max={1440}
          list={estimateOptionsId}
          error={errors.estimatedMinutes?.message}
          {...register("estimatedMinutes")}
        />
        <datalist id={estimateOptionsId}>
          {[15, 30, 60, 120].map((minutes) => <option key={minutes} value={minutes} />)}
        </datalist>
      </div>

      {!initialData && (
        <FormControl
          as="textarea"
          label="Subtasks"
          hint="Add up to eight subtasks, one title per line."
          rows={4}
          {...register("subtasksText")}
        />
      )}

      <div className="ui-dialog-actions border-t border-line pt-4">
        <Button variant="secondary" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : initialData ? "Save changes" : "Create task"}
        </Button>
      </div>
    </form>
  );
}
