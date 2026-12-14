import { useState } from "react";
import { Plus, ListTodo } from "lucide-react";

import { useTasks } from "../../context/TaskContext";
import { useAuth } from "../../context/AuthContext";
import { useSchedule } from "../../context/ScheduleContext";
import { isSessionCurrent } from "../../services/sessionUtils";
import { EmptyState, ErrorState, Feedback, LoadingState } from "../ui/Feedback";
import { ConfirmDialog } from "../ui/Modal";
import { PageHeader } from "../ui/Page";
import { Button } from "../ui/Primitives";
import AddTaskModal from "./AddTaskModal";
import TaskCard from "./TaskCard";

export default function TaskManagement() {
  const { session } = useAuth();
  const { refreshSchedules } = useSchedule();
  const {
    tasks, addTask, updateTask, deleteTask, toggleTask, isTasksLoading, taskError, refreshTasks,
  } = useTasks();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [taskToDelete, setTaskToDelete] = useState(null);
  const [filter, setFilter] = useState("All");
  const [actionError, setActionError] = useState("");

  const filteredTasks = tasks.filter((task) => filter === "All" || task.status === filter);

  function openForm(task = null) {
    setActionError("");
    setEditingTask(task);
    setIsModalOpen(true);
  }

  function closeForm() {
    setIsModalOpen(false);
    setEditingTask(null);
  }

  async function handleSubmit(values) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession)) return;

    if (editingTask) {
      await updateTask(editingTask.id, values);
    } else {
      await addTask(values);
    }

    if (isSessionCurrent(requestSession)) closeForm();
  }

  async function handleDelete() {
    const requestSession = session;
    if (!taskToDelete || !isSessionCurrent(requestSession)) return;
    setTaskToDelete(null);
    setActionError("");

    try {
      const deleted = await deleteTask(taskToDelete.id);
      if (deleted && isSessionCurrent(requestSession)) void refreshSchedules();
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        setActionError(error.message || "Unable to delete your task.");
      }
    }
  }

  async function handleToggle(id) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession)) return;
    setActionError("");

    try {
      await toggleTask(id);
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        setActionError(error.message || "Unable to update your task.");
      }
    }
  }

  return (
    <section>
      <PageHeader
        title="My Tasks"
        description="Organise your work and track what’s done."
        actions={<Button onClick={() => openForm()}><Plus size={18} aria-hidden="true" /> Add a task</Button>}
      />

      <div className="space-y-4">
        {actionError && <Feedback tone="error">{actionError}</Feedback>}

        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter tasks">
          {["All", "Pending", "In progress", "Completed"].map((item) => (
            <Button
              key={item}
              variant={filter === item ? "primary" : "secondary"}
              onClick={() => setFilter(item)}
              aria-pressed={filter === item}
            >
              {item}
            </Button>
          ))}
        </div>

        {isTasksLoading ? (
          <LoadingState>Loading your tasks…</LoadingState>
        ) : taskError ? (
          <ErrorState onRetry={() => void refreshTasks()}>{taskError}</ErrorState>
        ) : filteredTasks.length ? (
          <div className="space-y-3">
            <p className="text-sm text-muted" role="status">
              {filteredTasks.length} {filteredTasks.length === 1 ? "task" : "tasks"}
            </p>
            {filteredTasks.map((task) => (
              <TaskCard key={task.id} task={task} onToggle={handleToggle} onEdit={openForm} onDelete={setTaskToDelete} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={ListTodo}
            title={filter === "All" ? "No tasks yet" : "No matching tasks"}
            description={filter === "All" ? "Add a task to start organising your work." : "Choose another filter to see more tasks."}
          />
        )}
      </div>

      <AddTaskModal isOpen={isModalOpen} onClose={closeForm} onSubmit={handleSubmit} initialData={editingTask} />
      <ConfirmDialog
        open={Boolean(taskToDelete)}
        title="Delete task?"
        description={taskToDelete ? `“${taskToDelete.title}” will be removed from My Tasks.` : undefined}
        onClose={() => setTaskToDelete(null)}
        onConfirm={() => void handleDelete()}
        confirmLabel="Delete task"
        destructive
      />
    </section>
  );
}
