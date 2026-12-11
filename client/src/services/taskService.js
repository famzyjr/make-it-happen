
import { apiRequest } from "./api";

// Convert frontend category values to backend values.
function toBackendCategory(category) {
  return category.toLowerCase();
}

// Convert frontend priority values to backend values.
function toBackendPriority(priority) {
  return priority.toLowerCase();
}

// Convert frontend status values to backend values.
function toBackendStatus(status) {
  const statuses = {
    Pending: "pending",
    "In progress": "in_progress",
    Completed: "completed",
  };

  return statuses[status] || status.toLowerCase();
}

// Convert backend task data to frontend format.
function toFrontendTask(task) {
  const categories = {
    personal: "Personal",
    education: "Education",
    work: "Work",
    project: "Project",
    other: "Other",
  };

  const priorities = {
    low: "Low",
    medium: "Medium",
    high: "High",
  };

  const statuses = {
    pending: "Pending",
    in_progress: "In progress",
    completed: "Completed",
  };

  return {
    ...task,
    category: categories[task.category] || task.category,
    priority: priorities[task.priority] || task.priority,
    status: statuses[task.status] || task.status,
    dueDate: task.due_date || "",
    estimatedMinutes: task.estimated_minutes ?? "",
    createdAt: task.created_at,
    updatedAt: task.updated_at,
    completedAt: task.completed_at,
    subtasks: task.subtasks || [],
  };
}

// Convert frontend task data to backend format.
function toBackendTask(task) {
  const payload = {};

  if ("title" in task) {
    payload.title = task.title;
  }

  if ("description" in task) {
    payload.description = task.description;
  }

  if ("category" in task) {
    payload.category = toBackendCategory(task.category);
  }

  if ("priority" in task) {
    payload.priority = toBackendPriority(task.priority);
  }

  if ("status" in task) {
    payload.status = toBackendStatus(task.status);
  }

  if ("dueDate" in task) {
    payload.due_date = task.dueDate || null;
  }

  if ("estimatedMinutes" in task) {
    payload.estimated_minutes =
      task.estimatedMinutes === "" ||
      task.estimatedMinutes == null
        ? null
        : Number(task.estimatedMinutes);
  }

  return payload;
}

// Get tasks belonging to the logged-in user.
export async function getTasks(token) {
  const response = await apiRequest("/api/tasks", {
    token,
  });

  return response.items.map(toFrontendTask);
}

// Create a task.
export async function createTask(task, token) {
  const response = await apiRequest("/api/tasks", {
    method: "POST",
    body: JSON.stringify(toBackendTask(task)),
    token,
  });

  return toFrontendTask(response);
}

// Update a task.
export async function updateTask(id, changes, token) {
  const response = await apiRequest(`/api/tasks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(toBackendTask(changes)),
    token,
  });

  return toFrontendTask(response);
}

// Delete a task.
export async function deleteTask(id, token) {
  return apiRequest(`/api/tasks/${id}`, {
    method: "DELETE",
    token,
  });
}
