
import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

const TaskContext = createContext(null);

const initialTasks = [
  {
    id: "task-1",
    title: "Review BCH 205",
    description: "Revise nucleosides, nucleotides and DNA structure.",
    category: "Education",
    priority: "High",
    dueDate: "",
    estimatedMinutes: "60",
    status: "In progress",
    createdAt: new Date().toISOString(),
  },
  {
    id: "task-2",
    title: "Complete project documentation",
    description: "Work on the Make It Happen project documentation.",
    category: "Project",
    priority: "Medium",
    dueDate: "",
    estimatedMinutes: "60",
    status: "Pending",
    createdAt: new Date().toISOString(),
  },
  {
    id: "task-3",
    title: "Organise study resources",
    description: "Arrange lecture notes and study materials.",
    category: "Personal",
    priority: "Low",
    dueDate: "",
    estimatedMinutes: "30",
    status: "Completed",
    createdAt: new Date().toISOString(),
  },
];

export function TaskProvider({ children }) {
  const [tasks, setTasks] = useState(() => {
    try {
      const savedTasks = localStorage.getItem(
        "make-it-happen-tasks"
      );

      return savedTasks ? JSON.parse(savedTasks) : initialTasks;
    } catch {
      return initialTasks;
    }
  });

  useEffect(() => {
    localStorage.setItem(
      "make-it-happen-tasks",
      JSON.stringify(tasks)
    );
  }, [tasks]);

  function addTask(task) {
    const newTask = {
      ...task,
      id: crypto.randomUUID(),
      status: "Pending",
      createdAt: new Date().toISOString(),
    };

    setTasks((currentTasks) => [newTask, ...currentTasks]);

    return newTask;
  }

  function updateTask(id, updatedDetails) {
    setTasks((currentTasks) =>
      currentTasks.map((task) =>
        task.id === id
          ? { ...task, ...updatedDetails }
          : task
      )
    );
  }

  function deleteTask(id) {
    setTasks((currentTasks) =>
      currentTasks.filter((task) => task.id !== id)
    );
  }

  function toggleTask(id) {
    setTasks((currentTasks) =>
      currentTasks.map((task) => {
        if (task.id !== id) return task;

        return {
          ...task,
          status:
            task.status === "Completed"
              ? "Pending"
              : "Completed",
        };
      })
    );
  }

  return (
    <TaskContext.Provider
      value={{
        tasks,
        addTask,
        updateTask,
        deleteTask,
        toggleTask,
      }}
    >
      {children}
    </TaskContext.Provider>
  );
}

export function useTasks() {
  const context = useContext(TaskContext);

  if (!context) {
    throw new Error(
      "useTasks must be used inside TaskProvider"
    );
  }

  return context;
}
