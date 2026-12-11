
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { useAuth } from "./AuthContext";

import {
  getTasks,
  createTask,
  updateTask as updateTaskRequest,
  deleteTask as deleteTaskRequest,
} from "../services/taskService";

import { TOKEN_KEY } from "../services/api";

const TaskContext = createContext(null);

export function TaskProvider({ children }) {
  const { user, isLoading: isAuthLoading } = useAuth();

  const [tasks, setTasks] = useState([]);
  const [isTasksLoading, setIsTasksLoading] = useState(true);
  const [taskError, setTaskError] = useState("");

  // Identifies the latest account/session request.
  const requestVersion = useRef(0);

  // Load tasks whenever the authenticated account changes.
  useEffect(() => {
    const currentVersion = ++requestVersion.current;

    async function loadTasks() {
      if (isAuthLoading) return;

      if (!user) {
        setTasks([]);
        setTaskError("");
        setIsTasksLoading(false);
        return;
      }

      const token = localStorage.getItem(TOKEN_KEY);

      if (!token) {
        setTasks([]);
        setTaskError("Your session has expired. Please log in again.");
        setIsTasksLoading(false);
        return;
      }

      setTasks([]);
      setTaskError("");
      setIsTasksLoading(true);

      try {
        const userTasks = await getTasks(token);

        // Ignore results from an older account or session.
        if (
          requestVersion.current === currentVersion &&
          localStorage.getItem(TOKEN_KEY) === token
        ) {
          setTasks(userTasks);
        }
      } catch (error) {
        if (requestVersion.current === currentVersion) {
          setTaskError(error.message || "Unable to load your tasks.");
        }
      } finally {
        if (requestVersion.current === currentVersion) {
          setIsTasksLoading(false);
        }
      }
    }

    loadTasks();

    return () => {
      requestVersion.current += 1;
    };
  }, [user?.id, isAuthLoading]);

  // Check whether a request still belongs to the active session.
  function isCurrentSession(version, token) {
    return (
      requestVersion.current === version &&
      localStorage.getItem(TOKEN_KEY) === token
    );
  }

  // Create a task.
  async function addTask(task) {
    const token = localStorage.getItem(TOKEN_KEY);
    const version = requestVersion.current;

    if (!user || !token) {
      throw new Error("Please log in before creating a task.");
    }

    const newTask = await createTask(task, token);

    if (isCurrentSession(version, token)) {
      setTasks((currentTasks) => [newTask, ...currentTasks]);
    }

    return newTask;
  }

  // Update a task.
  async function updateTask(id, changes) {
    const token = localStorage.getItem(TOKEN_KEY);
    const version = requestVersion.current;

    if (!user || !token) {
      throw new Error("Please log in before updating a task.");
    }

    const updatedTask = await updateTaskRequest(id, changes, token);

    if (isCurrentSession(version, token)) {
      setTasks((currentTasks) =>
        currentTasks.map((task) =>
          task.id === id ? updatedTask : task
        )
      );
    }

    return updatedTask;
  }

  // Delete a task.
  async function deleteTask(id) {
    const token = localStorage.getItem(TOKEN_KEY);
    const version = requestVersion.current;

    if (!user || !token) {
      throw new Error("Please log in before deleting a task.");
    }

    await deleteTaskRequest(id, token);

    if (isCurrentSession(version, token)) {
      setTasks((currentTasks) =>
        currentTasks.filter((task) => task.id !== id)
      );
    }
  }

  // Toggle task completion.
  async function toggleTask(id) {
    const task = tasks.find((item) => item.id === id);

    if (!task) return;

    const newStatus =
      task.status === "Completed" ? "Pending" : "Completed";

    return updateTask(id, { status: newStatus });
  }

  const value = {
    tasks,
    isTasksLoading,
    taskError,
    addTask,
    updateTask,
    deleteTask,
    toggleTask,
  };

  return (
    <TaskContext.Provider value={value}>
      {children}
    </TaskContext.Provider>
  );
}

export function useTasks() {
  const context = useContext(TaskContext);

  if (!context) {
    throw new Error("useTasks must be used inside TaskProvider");
  }

  return context;
}
