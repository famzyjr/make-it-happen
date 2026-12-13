import { apiRequest } from "./api";

function mapSchedule(schedule) {
  return {
    id: schedule.id,
    title: schedule.title,
    date: schedule.date,
    startTime: schedule.start_time,
    endTime: schedule.end_time,
    category: schedule.category,
    source: schedule.source || "Manual",
    createdAt: schedule.created_at,
  };
}

function toApiSchedule(schedule) {
  return {
    title: schedule.title,
    date: schedule.date,
    start_time: schedule.startTime ?? schedule.start_time,
    end_time: schedule.endTime ?? schedule.end_time,
    category: schedule.category || "Personal",
    source: schedule.source || "Manual",
  };
}

export async function getSchedules(session, signal) {
  const result = await apiRequest("/api/schedules", { session, signal });
  return (result.items || []).map(mapSchedule);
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
        start_time: item.start_time,
        end_time: item.end_time,
        category: item.category || "Personal",
      })),
    }),
    session,
    signal,
  });

  return (result.items || []).map(mapSchedule);
}

export async function updateSchedule(id, updates, session, signal) {
  const payload = {};

  if (updates.title !== undefined) payload.title = updates.title;
  if (updates.date !== undefined) payload.date = updates.date;
  if (updates.startTime !== undefined) payload.start_time = updates.startTime;
  if (updates.endTime !== undefined) payload.end_time = updates.endTime;
  if (updates.category !== undefined) payload.category = updates.category;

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
