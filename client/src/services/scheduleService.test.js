import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({ apiRequest: vi.fn() }));

import { apiRequest } from "./api";
import {
  approveScheduleProposal,
  createSchedule,
  updateSchedule,
} from "./scheduleService";

const session = { token: "test" };
const scheduleResponse = {
  id: "block-id",
  title: "Review",
  date: "2035-04-12",
  start_time: "09:00",
  end_time: "10:00",
  category: "Work",
  source: "Manual",
  created_at: "2035-04-01T00:00:00Z",
  task_id: "task-id",
};

beforeEach(() => vi.clearAllMocks());

describe("schedule task relationship mapping", () => {
  it("maps task_id from API responses and sends explicit associations on create", async () => {
    apiRequest.mockResolvedValue(scheduleResponse);

    const created = await createSchedule(
      {
        title: "Review",
        date: "2035-04-12",
        startTime: "09:00",
        endTime: "10:00",
        category: "Work",
        taskId: "task-id",
      },
      session
    );

    expect(created.taskId).toBe("task-id");
    expect(JSON.parse(apiRequest.mock.calls[0][1].body).task_id).toBe("task-id");
  });

  it("preserves explicit null as a PATCH unlink and omits an unchanged relationship", async () => {
    apiRequest.mockResolvedValue({ ...scheduleResponse, task_id: null });

    const updated = await updateSchedule("block-id", { taskId: null }, session);
    expect(updated.taskId).toBeNull();
    expect(JSON.parse(apiRequest.mock.calls[0][1].body)).toEqual({ task_id: null });

    apiRequest.mockClear();
    await updateSchedule("block-id", { title: "Snapshot edit" }, session);
    expect(JSON.parse(apiRequest.mock.calls[0][1].body)).toEqual({ title: "Snapshot edit" });
  });

  it("includes only explicitly supplied links in an approved batch", async () => {
    apiRequest.mockResolvedValue({ items: [scheduleResponse] });

    await approveScheduleProposal(
      [
        {
          title: "Review",
          date: "2035-04-12",
          start_time: "09:00",
          end_time: "10:00",
          category: "Work",
          taskId: "task-id",
        },
      ],
      session
    );

    expect(JSON.parse(apiRequest.mock.calls[0][1].body).items[0].task_id).toBe("task-id");
  });
});
