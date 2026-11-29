
import { createContext, useContext, useEffect, useState } from "react";
import { storageService } from "../services/storageService";

const TaskContext = createContext(null);



function getInitialTasks() {
  const savedTasks = storageService.getTasks();

  // Use saved data, including an intentionally empty task list.
  return savedTasks !== null ? savedTasks : initialTasks;
}

export function TaskProvider({ children }) {
  const [tasks, setTasks] = useState(getInitialTasks);

  useEffect(() => {
    storageService.saveTasks(tasks);
  }, [tasks]);

  const addTask = (taskData) => {
    const newTask = {
      id: crypto.randomUUID(),
      title: taskData.title.trim(),
      description: taskData.description || "",
      category: taskData.category || "Inbox",
      priority: taskData.priority || "Medium",
      dueDate: taskData.dueDate || "",
      time: taskData.time || "",
      completed: false,
      subtasks: taskData.subtasks || [],
      createdAt: new Date().toISOString(),
    };

    setTasks((currentTasks) => [newTask, ...currentTasks]);

    return newTask;
  };

  const updateTask = (taskId, updates) => {
    setTasks((currentTasks) =>
      currentTasks.map((task) =>
        task.id === taskId ? { ...task, ...updates } : task
      )
    );
  };

  const deleteTask = (taskId) => {
    setTasks((currentTasks) =>
      currentTasks.filter((task) => task.id !== taskId)
    );
  };

  const toggleTask = (taskId) => {
    setTasks((currentTasks) =>
      currentTasks.map((task) =>
        task.id === taskId
          ? { ...task, completed: !task.completed }
          : task
      )
    );
  };

  const value = {
    tasks,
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
    throw new Error("useTasks must be used inside a TaskProvider");
  }

  return context;
}
