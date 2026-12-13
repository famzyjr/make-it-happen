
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

export async function getSchedules() {
  const result = await apiRequest("/api/schedules");
  return (result.items || []).map(mapSchedule);
}

export async function createSchedule(schedule) {
  const result = await apiRequest("/api/schedules", {
    method: "POST",
    body: JSON.stringify(toApiSchedule(schedule)),
  });

  return mapSchedule(result);
}

export async function approveScheduleProposal(items) {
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
  });

  return (result.items || []).map(mapSchedule);
}

export async function updateSchedule(id, updates) {
  const payload = {};

  if (updates.title !== undefined) payload.title = updates.title;
  if (updates.date !== undefined) payload.date = updates.date;
  if (updates.startTime !== undefined) {
    payload.start_time = updates.startTime;
  }
  if (updates.endTime !== undefined) {
    payload.end_time = updates.endTime;
  }
  if (updates.category !== undefined) {
    payload.category = updates.category;
  }

  const result = await apiRequest(
    `/api/schedules/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );

  return mapSchedule(result);
}

export async function deleteSchedule(id) {
  return apiRequest(
    `/api/schedules/${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
}

export async function deleteAllSchedules() {
  return apiRequest("/api/schedules", {
    method: "DELETE",
  });
}
