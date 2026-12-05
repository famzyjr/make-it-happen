
import { useState } from "react";
import { Plus, ListTodo } from "lucide-react";
import { useTasks } from "../../context/TaskContext";
import AddTaskModal from "./AddTaskModal";
import TaskCard from "./TaskCard";

export default function TaskManagement() {
  const { tasks, addTask, updateTask, deleteTask, toggleTask } = useTasks();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [filter, setFilter] = useState("All");

  const filteredTasks = tasks.filter((task) => {
    if (filter === "All") return true;
    return task.status === filter;
  });

  function openCreateModal() {
    setEditingTask(null);
    setIsModalOpen(true);
  }

  function openEditModal(task) {
    setEditingTask(task);
    setIsModalOpen(true);
  }

  function handleSubmit(values) {
    if (editingTask) {
      updateTask(editingTask.id, values);
    } else {
      addTask(values);
    }

    setIsModalOpen(false);
    setEditingTask(null);
  }

  function handleDelete(id) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this task?"
    );

    if (confirmed) deleteTask(id);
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
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-500 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600600"
        >
          <Plus size={18} aria-hidden="true" />
          Add a task
        </button>
      </div>

      <div className="flex flex-wrap gap-2" aria-label="Filter tasks">
        {["All", "Pending", "In progress", "Completed"].map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setFilter(item)}
            aria-pressed={filter === item}
            className={`rounded-full px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600600 ${
              filter === item
                ? "bg-brand-500 text-white"
                : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50"
            }`}
          >
            {item}
          </button>
        ))}
      </div>

      <p className="text-sm text-gray-500" aria-live="polite">
        Showing {filteredTasks.length} {filteredTasks.length === 1 ? "task" : "tasks"}
      </p>

      {filteredTasks.length > 0 ? (
        <div className="space-y-3">
          {filteredTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onToggle={toggleTask}
              onEdit={openEditModal}
              onDelete={handleDelete}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
          <ListTodo size={30} className="mx-auto text-gray-400" aria-hidden="true" />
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
              className="mt-4 text-sm font-semibold text-brand-600600 hover:text-brand-600700 focus-visible:outline-2 focus-visible:outline-brand-600600"
            >
              Create a task
            </button>
          )}
        </div>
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
