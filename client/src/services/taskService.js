import { apiRequest } from "./api";

function toBackendCategory(category) {
  return category.toLowerCase();
}

function toBackendPriority(priority) {
  return priority.toLowerCase();
}

function toBackendStatus(status) {
  const statuses = {
    Pending: "pending",
    "In progress": "in_progress",
    Completed: "completed",
  };

  return statuses[status] || status.toLowerCase();
}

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

function toBackendTask(task) {
  const payload = {};

  if ("title" in task) payload.title = task.title;
  if ("description" in task) payload.description = task.description;
  if ("category" in task) payload.category = toBackendCategory(task.category);
  if ("priority" in task) payload.priority = toBackendPriority(task.priority);
  if ("status" in task) payload.status = toBackendStatus(task.status);
  if ("dueDate" in task) payload.due_date = task.dueDate || null;

  if ("estimatedMinutes" in task) {
    payload.estimated_minutes =
      task.estimatedMinutes === "" || task.estimatedMinutes == null
        ? null
        : Number(task.estimatedMinutes);
  }

  if ("subtasks" in task) {
    payload.subtasks = (task.subtasks || []).map((subtask) => ({
      title: subtask.title,
      ...(subtask.estimatedMinutes !== undefined && subtask.estimatedMinutes !== "" && subtask.estimatedMinutes != null
        ? { estimated_minutes: Number(subtask.estimatedMinutes) }
        : {}),
    }));
  }

  return payload;
}

function toBackendSubtasks(subtasks) {
  return subtasks.map((subtask) => ({
    title: subtask.title,
    ...(subtask.estimatedMinutes !== "" && subtask.estimatedMinutes != null
      ? { estimated_minutes: Number(subtask.estimatedMinutes) }
      : {}),
  }));
}

export async function getTasks(session, signal) {
  const response = await apiRequest("/api/tasks", { session, signal });
  return response.items.map(toFrontendTask);
}

export async function createTask(task, session, signal) {
  const response = await apiRequest("/api/tasks", {
    method: "POST",
    body: JSON.stringify(toBackendTask(task)),
    session,
    signal,
  });

  return toFrontendTask(response);
}

export async function updateTask(id, changes, session, signal) {
  const response = await apiRequest(`/api/tasks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(toBackendTask(changes)),
    session,
    signal,
  });

  return toFrontendTask(response);
}

export function deleteTask(id, session, signal) {
  return apiRequest(`/api/tasks/${id}`, {
    method: "DELETE",
    session,
    signal,
  });
}

export async function appendSubtasks(id, subtasks, session, signal) {
  const response = await apiRequest(`/api/tasks/${id}/subtasks`, {
    method: "POST",
    body: JSON.stringify({ subtasks: toBackendSubtasks(subtasks) }),
    session,
    signal,
  });
  return toFrontendTask(response);
}

export async function updateSubtask(taskId, subtaskId, changes, session, signal) {
  const payload = {};
  if ("title" in changes) payload.title = changes.title;
  if ("estimatedMinutes" in changes) {
    payload.estimated_minutes =
      changes.estimatedMinutes === "" || changes.estimatedMinutes == null
        ? null
        : Number(changes.estimatedMinutes);
  }
  if ("completed" in changes) payload.completed = changes.completed;

  const response = await apiRequest(
    `/api/tasks/${taskId}/subtasks/${subtaskId}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
      session,
      signal,
    }
  );
  return toFrontendTask(response);
}

export function deleteSubtask(taskId, subtaskId, session, signal) {
  return apiRequest(
    `/api/tasks/${taskId}/subtasks/${subtaskId}`,
    {
      method: "DELETE",
      session,
      signal,
    }
  ).then((response) => toFrontendTask(response));
}

export async function generateTaskBreakdown(payload, session, signal) {
  const response = await apiRequest("/api/tasks/breakdown", {
    method: "POST",
    body: JSON.stringify({
      title: payload.title,
      ...(payload.description ? { description: payload.description } : {}),
      ...(payload.dueDate ? { due_date: payload.dueDate } : {}),
      existing_subtasks: payload.existingSubtasks || [],
    }),
    session,
    signal,
  });

  return response;
}
