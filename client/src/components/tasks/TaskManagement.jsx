
import { useState } from "react";
import { Plus, ListTodo } from "lucide-react";

import { useTasks } from "../../context/TaskContext";
import { useAuth } from "../../context/AuthContext";
import { isSessionCurrent } from "../../services/sessionUtils";
import AddTaskModal from "./AddTaskModal";
import TaskCard from "./TaskCard";

export default function TaskManagement() {
  const { session } = useAuth();
  const {
    tasks,
    addTask,
    updateTask,
    deleteTask,
    toggleTask,
    isTasksLoading,
    taskError,
  } = useTasks();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [filter, setFilter] = useState("All");
  const [actionError, setActionError] = useState("");

  const filteredTasks = tasks.filter((task) => {
    if (filter === "All") return true;
    return task.status === filter;
  });

  function openCreateModal() {
    setActionError("");
    setEditingTask(null);
    setIsModalOpen(true);
  }

  function openEditModal(task) {
    setActionError("");
    setEditingTask(task);
    setIsModalOpen(true);
  }

  async function handleSubmit(values) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession)) return;
    setActionError("");

    try {
      if (editingTask) {
        await updateTask(editingTask.id, values);
      } else {
        await addTask(values);
      }

      if (!isSessionCurrent(requestSession)) return;
      setIsModalOpen(false);
      setEditingTask(null);
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        setActionError(error.message || "Unable to save your task.");
      }
    }
  }

  async function handleDelete(id) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession)) return;
    const confirmed = window.confirm(
      "Are you sure you want to delete this task?"
    );

    if (!confirmed) return;

    setActionError("");

    try {
      await deleteTask(id);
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
    <section className="space-y-5" aria-labelledby="task-management-heading">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="task-management-heading"
            className="text-xl font-bold text-gray-900"
          >
            My tasks
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            Keep track of everything you need to get done.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-500 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
        >
          <Plus size={18} aria-hidden="true" />
          Add a task
        </button>
      </div>

      {(taskError || actionError) && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          {actionError || taskError}
        </p>
      )}

      <div className="flex flex-wrap gap-2" aria-label="Filter tasks">
        {["All", "Pending", "In progress", "Completed"].map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setFilter(item)}
            aria-pressed={filter === item}
            className={`rounded-full px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
              filter === item
                ? "bg-brand-500 text-white"
                : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50"
            }`}
          >
            {item}
          </button>
        ))}
      </div>

      {isTasksLoading ? (
        <p className="py-10 text-center text-sm text-gray-500" role="status">
          Loading your tasks...
        </p>
      ) : (
        <>
          <p className="text-sm text-gray-500" aria-live="polite">
            Showing {filteredTasks.length}{" "}
            {filteredTasks.length === 1 ? "task" : "tasks"}
          </p>

          {filteredTasks.length > 0 ? (
            <div className="space-y-3">
              {filteredTasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  onToggle={handleToggle}
                  onEdit={openEditModal}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
              <ListTodo
                size={30}
                className="mx-auto text-gray-400"
                aria-hidden="true"
              />

              <h3 className="mt-3 font-semibold text-gray-900">
                No tasks found
              </h3>

              <p className="mt-1 text-sm text-gray-500">
                {filter === "All"
                  ? "Create your first task to get started."
                  : `You don't have any ${filter.toLowerCase()} tasks.`}
              </p>

              {filter === "All" && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="mt-4 text-sm font-semibold text-brand-600 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-600"
                >
                  Create a task
                </button>
              )}
            </div>
          )}
        </>
      )}

      <AddTaskModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingTask(null);
        }}
        onSubmit={handleSubmit}
        initialData={editingTask}
      />
    </section>
  );
}
