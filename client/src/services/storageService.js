
const TASKS_STORAGE_KEY = "mih-tasks";

export const storageService = {
  getTasks() {
    try {
      const savedTasks = localStorage.getItem(TASKS_STORAGE_KEY);
      return savedTasks ? JSON.parse(savedTasks) : null;
    } catch (error) {
      console.error("Error loading tasks:", error);
      return null;
    }
  },

  saveTasks(tasks) {
    try {
      localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks));
      return true;
    } catch (error) {
      console.error("Error saving tasks:", error);
      return false;
    }
  },

  clearTasks() {
    localStorage.removeItem(TASKS_STORAGE_KEY);
  },
};
