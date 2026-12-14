import { apiRequest } from "./api";

function getTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function extractCaptureText(session, text, signal) {
  return apiRequest("/api/captures/extract", {
    method: "POST",
    body: JSON.stringify({ text, timezone: getTimezone() }),
    session,
    signal,
  });
}

export function extractCaptureFile(session, file, signal) {
  const body = new FormData();
  body.append("file", file);
  body.append("timezone", getTimezone());

  return apiRequest("/api/captures/extract-file", {
    method: "POST",
    body,
    session,
    signal,
  });
}

export function breakdownCaptureTask(session, task, signal) {
  return apiRequest("/api/tasks/breakdown", {
    method: "POST",
    body: JSON.stringify({
      title: task.title,
      description: task.description || undefined,
      due_date: task.dueDate || undefined,
      existing_subtasks: task.subtasks.map((subtask) => subtask.title.trim()).filter(Boolean),
    }),
    session,
    signal,
  });
}
