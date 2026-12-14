import { useState } from "react";
import { Plus, ListTodo } from "lucide-react";

import { useTasks } from "../../context/TaskContext";
import { useAuth } from "../../context/AuthContext";
import { useSchedule } from "../../context/ScheduleContext";
import { isSessionCurrent } from "../../services/sessionUtils";
import { EmptyState, ErrorState, Feedback, LoadingState } from "../ui/Feedback";
import { ConfirmDialog } from "../ui/Modal";
import { PageHeader } from "../ui/Page";
import { Button, FormControl } from "../ui/Primitives";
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
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [pendingIds, setPendingIds] = useState(new Set());
  const [actionError, setActionError] = useState("");

  const query = search.trim().toLowerCase();
  const filteredTasks = tasks.filter((task) =>
    (filter === "All" || task.status === filter) &&
    (categoryFilter === "All" || task.category === categoryFilter) &&
    (priorityFilter === "All" || task.priority === priorityFilter) &&
    (!query || `${task.title} ${task.description || ""}`.toLowerCase().includes(query))
  );

  const today = new Date();
  const todayKey = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");

  const groups = [
    { title: "Overdue", tasks: filteredTasks.filter((task) => task.status !== "Completed" && task.dueDate && task.dueDate < todayKey) },
    { title: "Today", tasks: filteredTasks.filter((task) => task.status !== "Completed" && task.dueDate === todayKey) },
    { title: "Upcoming", tasks: filteredTasks.filter((task) => task.status !== "Completed" && task.dueDate && task.dueDate > todayKey) },
    { title: "Undated", tasks: filteredTasks.filter((task) => !task.dueDate) },
    { title: "Completed", tasks: filteredTasks.filter((task) => task.status === "Completed") },
  ].filter((group) => group.tasks.length);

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
    if (!isSessionCurrent(requestSession) || pendingIds.has(id)) return;
    setActionError("");
    setPendingIds((current) => new Set(current).add(id));

    try {
      await toggleTask(id);
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        setActionError(error.message || "Unable to update your task.");
      }
    } finally {
      setPendingIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormControl label="Search tasks" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title or description" />
          <FormControl as="select" label="Status" value={filter} onChange={(event) => setFilter(event.target.value)}>
            {["All", "Pending", "In progress", "Completed"].map((item) => <option key={item}>{item}</option>)}
          </FormControl>
          <FormControl as="select" label="Category" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
            {["All", "Personal", "Education", "Work", "Project", "Other"].map((item) => <option key={item}>{item}</option>)}
          </FormControl>
          <FormControl as="select" label="Priority" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}>
            {["All", "Low", "Medium", "High"].map((item) => <option key={item}>{item}</option>)}
          </FormControl>
        </div>

        {isTasksLoading ? (
          <LoadingState>Loading your tasks…</LoadingState>
        ) : taskError ? (
          <ErrorState onRetry={() => void refreshTasks()}>{taskError}</ErrorState>
        ) : groups.length ? (
          <div className="space-y-6">
            <p className="text-sm text-muted" role="status">
              {filteredTasks.length} {filteredTasks.length === 1 ? "task" : "tasks"}
            </p>
            {groups.map((group) => (
              <section key={group.title} className="space-y-3" aria-labelledby={`task-group-${group.title.toLowerCase()}`}>
                <h2 id={`task-group-${group.title.toLowerCase()}`} className="text-sm font-bold uppercase tracking-wide text-muted">
                  {group.title}
                </h2>
                {group.tasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    onToggle={handleToggle}
                    onEdit={openForm}
                    onDelete={setTaskToDelete}
                    pending={pendingIds.has(task.id)}
                  />
                ))}
              </section>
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
