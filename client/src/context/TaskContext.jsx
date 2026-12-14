import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { useAuth } from "./AuthContext";
import {
  createTask,
  deleteTask as deleteTaskRequest,
  getTasks,
  updateTask as updateTaskRequest,
} from "../services/taskService";
import { SessionChangedError } from "../services/api";
import { isSessionCurrent } from "../services/sessionUtils";

const TaskContext = createContext(null);

function combinedSignal(session, signal) {
  if (!signal) return session.signal;
  if (signal === session.signal) return signal;
  return AbortSignal.any([session.signal, signal]);
}

export function TaskProvider({ children }) {
  const { session } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [isTasksLoading, setIsTasksLoading] = useState(true);
  const [taskError, setTaskError] = useState("");
  const requestVersion = useRef(0);

  const refreshTasks = useCallback(async (signal) => {
    const requestSession = session;
    const version = ++requestVersion.current;

    if (!isSessionCurrent(requestSession)) return null;

    setTasks([]);
    setTaskError("");
    setIsTasksLoading(true);

    const isCurrentRequest = () =>
      requestVersion.current === version && isSessionCurrent(requestSession);

    try {
      const result = await getTasks(
        requestSession,
        combinedSignal(requestSession, signal)
      );

      if (!isCurrentRequest()) return null;
      setTasks(result);
      return result;
    } catch (error) {
      if (isCurrentRequest()) {
        setTaskError(error.message || "Unable to load your tasks.");
      }
      return null;
    } finally {
      if (isCurrentRequest()) setIsTasksLoading(false);
    }
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (active) void refreshTasks(controller.signal);
    });

    return () => {
      active = false;
      requestVersion.current += 1;
      controller.abort();
    };
  }, [refreshTasks]);

  function requireCurrentSession() {
    if (!isSessionCurrent(session)) throw new SessionChangedError();
    return session;
  }

  async function addTask(task) {
    const requestSession = requireCurrentSession();

    try {
      const created = await createTask(task, requestSession);
      if (!isSessionCurrent(requestSession)) return null;
      setTasks((current) => [created, ...current]);
      return created;
    } catch (error) {
      if (!isSessionCurrent(requestSession)) return null;
      throw error;
    }
  }

  async function updateTask(id, changes) {
    const requestSession = requireCurrentSession();

    try {
      const updated = await updateTaskRequest(id, changes, requestSession);
      if (!isSessionCurrent(requestSession)) return null;
      setTasks((current) =>
        current.map((task) => (task.id === id ? updated : task))
      );
      return updated;
    } catch (error) {
      if (!isSessionCurrent(requestSession)) return null;
      throw error;
    }
  }

  async function deleteTask(id) {
    const requestSession = requireCurrentSession();

    try {
      await deleteTaskRequest(id, requestSession);
      if (!isSessionCurrent(requestSession)) return false;
      setTasks((current) => current.filter((task) => task.id !== id));
      return true;
    } catch (error) {
      if (!isSessionCurrent(requestSession)) return false;
      throw error;
    }
  }

  async function toggleTask(id) {
    const task = tasks.find((item) => item.id === id);
    if (!task) return null;

    const status = task.status === "Completed" ? "Pending" : "Completed";
    return updateTask(id, { status });
  }

  function replaceTask(updated) {
    if (!isSessionCurrent(session) || !updated?.id) return;
    setTasks((current) =>
      current.some((task) => task.id === updated.id)
        ? current.map((task) => (task.id === updated.id ? updated : task))
        : [updated, ...current]
    );
  }

  const value = {
    tasks,
    isTasksLoading,
    taskError,
    refreshTasks,
    addTask,
    updateTask,
    deleteTask,
    toggleTask,
    replaceTask,
  };

  return <TaskContext.Provider value={value}>{children}</TaskContext.Provider>;
}

export function useTasks() {
  const context = useContext(TaskContext);

  if (!context) {
    throw new Error("useTasks must be used inside TaskProvider");
  }

  return context;
}
