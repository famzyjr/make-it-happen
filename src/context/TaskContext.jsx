
import { createContext, useContext, useEffect, useState } from "react";
import { storageService } from "../services/storageService";

const TaskContext = createContext(null);

const initialTasks = [
  {
    id: "task-1",
    title: "Complete project proposal",
    description: "Work on the project proposal.",
    category: "Work",
    priority: "High",
    dueDate: "",
    time: "08:20 AM",
    completed: false,
    subtasks: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: "task-2",
    title: "Study for BCH 205",
    description: "Revise nucleotides and DNA structures.",
    category: "Study",
    priority: "Medium",
    dueDate: "",
    time: "10:20 AM",
    completed: false,
    subtasks: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: "task-3",
    title: "Take a short exercise break",
    description: "Take some time to exercise and relax.",
    category: "Health",
    priority: "Low",
    dueDate: "",
    time: "02:30 PM",
    completed: false,
    subtasks: [],
    createdAt: new Date().toISOString(),
  },
];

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
