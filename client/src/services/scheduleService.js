import { apiRequest } from "./api";

function mapSchedule(schedule) {
  const fields = ["id", "title", "date", "start_time", "end_time", "category"];
  if (fields.some((field) => typeof schedule?.[field] !== "string")) {
    throw new Error("The server returned an incomplete calendar block.");
  }
  return {
    id: schedule.id,
    title: schedule.title,
    date: schedule.date,
    startTime: schedule.start_time,
    endTime: schedule.end_time,
    category: schedule.category,
    source: schedule.source || "Manual",
    createdAt: schedule.created_at,
    taskId: schedule.task_id ?? null,
  };
}

function toApiSchedule(schedule) {
  const payload = {
    title: schedule.title,
    date: schedule.date,
    start_time: schedule.startTime ?? schedule.start_time,
    end_time: schedule.endTime ?? schedule.end_time,
    category: schedule.category || "Personal",
    source: schedule.source || "Manual",
  };

  if ("taskId" in schedule || "task_id" in schedule) {
    payload.task_id = schedule.taskId ?? schedule.task_id ?? null;
  }

  return payload;
}

export async function getSchedules(session, signal) {
  const result = await apiRequest("/api/schedules", { session, signal });
  if (!Array.isArray(result?.items)) {
    throw new Error("The server returned an incomplete calendar.");
  }
  return result.items.map(mapSchedule);
}

export async function createSchedule(schedule, session, signal) {
  const result = await apiRequest("/api/schedules", {
    method: "POST",
    body: JSON.stringify(toApiSchedule(schedule)),
    session,
    signal,
  });

  return mapSchedule(result);
}

export async function approveScheduleProposal(items, session, signal) {
  const result = await apiRequest("/api/schedules/batch", {
    method: "POST",
    body: JSON.stringify({
      items: items.map((item) => ({
        title: item.title,
        date: item.date,
        start_time: item.startTime ?? item.start_time,
        end_time: item.endTime ?? item.end_time,
        category: item.category || "Personal",
        ...("taskId" in item || "task_id" in item
          ? { task_id: item.taskId ?? item.task_id ?? null }
          : {}),
      })),
    }),
    session,
    signal,
  });

  if (!Array.isArray(result?.items) || result.items.length !== items.length) {
    throw new Error("The server did not confirm all approved blocks.");
  }
  return result.items.map(mapSchedule);
}

export async function updateSchedule(id, updates, session, signal) {
  const payload = {};

  if (updates.title !== undefined) payload.title = updates.title;
  if (updates.date !== undefined) payload.date = updates.date;
  if (updates.startTime !== undefined) payload.start_time = updates.startTime;
  if (updates.endTime !== undefined) payload.end_time = updates.endTime;
  if (updates.category !== undefined) payload.category = updates.category;
  if ("taskId" in updates || "task_id" in updates) {
    payload.task_id = updates.taskId ?? updates.task_id ?? null;
  }

  const result = await apiRequest(
    `/api/schedules/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
      session,
      signal,
    }
  );

  return mapSchedule(result);
}

export function deleteSchedule(id, session, signal) {
  return apiRequest(
    `/api/schedules/${encodeURIComponent(id)}`,
    { method: "DELETE", session, signal }
  );
}

export function deleteAllSchedules(session, signal) {
  return apiRequest("/api/schedules", {
    method: "DELETE",
    session,
    signal,
  });
}
