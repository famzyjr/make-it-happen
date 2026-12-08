
import { useMemo, useState } from "react";
import { Plus, Search, ListTodo } from "lucide-react";
import { useTasks } from "../../context/TaskContext";
import AddTaskModal from "../tasks/AddTaskModal";
import TaskCard from "../tasks/TaskCard";

export default function TasksPanel() {
  const { tasks, addTask, updateTask, deleteTask, toggleTask } = useTasks();

  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);

  const visibleTasks = useMemo(() => {
    const query = search.trim().toLowerCase();

    return tasks.filter((task) => {
      return (
        !query ||
        task.title?.toLowerCase().includes(query) ||
        task.description?.toLowerCase().includes(query)
      );
    });
  }, [tasks, search]);

  const activeTasks = visibleTasks.filter(
    (task) => task.status === "Pending" || task.status === "In progress"
  );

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
    if (window.confirm("Are you sure you want to delete this task?")) {
      deleteTask(id);
    }
  }

  return (
    <section className="flex h-full min-h-0 flex-col bg-white">
      <header className="border-b border-slate-100 p-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Tasks</h2>
            <p className="mt-1 text-xs text-slate-500">
              Keep track of what needs to get done.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            aria-label="Add a task"
            title="Add a task"
            className="rounded-lg bg-emerald-700 p-2 text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>

        <label className="mt-4 flex items-center gap-2 rounded-full border border-slate-200 px-3 py-2 focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-100">
          <Search size={16} className="text-slate-400" aria-hidden="true" />
          <span className="sr-only">Search tasks</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search tasks..."
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
        </label>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3">
        <section aria-labelledby="active-tasks-heading">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Now</p>
              <h3
                id="active-tasks-heading"
                className="text-sm font-bold text-slate-900"
              >
                Free time · {activeTasks.length}
              </h3>
            </div>
          </div>

          {activeTasks.length > 0 ? (
            <div className="space-y-3">
              {activeTasks.map((task) => (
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
            <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">
              No active tasks. You're all caught up!
            </p>
          )}
        </section>

        <section aria-labelledby="all-tasks-heading">
          <div className="mb-3 flex items-center justify-between">
            <h3
              id="all-tasks-heading"
              className="text-sm font-bold text-slate-900"
            >
              All Tasks
            </h3>
            <span className="text-xs text-slate-400">
              {visibleTasks.length}
            </span>
          </div>

          {visibleTasks.length > 0 ? (
            <div className="space-y-3">
              {visibleTasks.map((task) => (
                <TaskCard
                  key={`all-${task.id}`}
                  task={task}
                  onToggle={toggleTask}
                  onEdit={openEditModal}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
              <ListTodo
                size={24}
                className="mx-auto text-slate-400"
                aria-hidden="true"
              />
              <p className="mt-2 text-sm font-semibold text-slate-700">
                No tasks found
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Try another search or create a task.
              </p>
            </div>
          )}
        </section>
      </div>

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
