import { beforeEach, describe, expect, it, vi } from "vitest";

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("./api", () => ({ apiRequest }));

import {
  appendSubtasks,
  createTask,
  deleteSubtask,
  generateTaskBreakdown,
  updateSubtask,
} from "./taskService";

const session = { token: "token-A" };

beforeEach(() => vi.clearAllMocks());

describe("task service integration", () => {
  it("creates tasks with only the caller-selected subtasks", async () => {
    apiRequest.mockResolvedValue({
      id: "task-1",
      title: "Prepare review",
      category: "work",
      priority: "high",
      status: "pending",
      due_date: null,
      estimated_minutes: null,
      subtasks: [{ id: "subtask-1", title: "Prepare outline", estimated_minutes: 20 }],
    });

    const task = await createTask({
      title: "Prepare review",
      description: "Review the deck",
      category: "Work",
      priority: "High",
      status: "Pending",
      dueDate: "",
      estimatedMinutes: "",
      subtasks: [{ title: "Prepare outline", estimatedMinutes: 20 }],
    }, session);

    expect(apiRequest).toHaveBeenCalledWith("/api/tasks", expect.objectContaining({
      method: "POST",
      session,
      body: JSON.stringify({
        title: "Prepare review",
        description: "Review the deck",
        category: "work",
        priority: "high",
        status: "pending",
        due_date: null,
        estimated_minutes: null,
        subtasks: [{ title: "Prepare outline", estimated_minutes: 20 }],
      }),
    }));
    expect(task.subtasks).toEqual([{ id: "subtask-1", title: "Prepare outline", estimated_minutes: 20 }]);
  });

  it("preserves append, edit, delete, and AI breakdown subtask operations", async () => {
    const canonicalTask = {
      id: "task-1",
      title: "Prepare review",
      category: "work",
      priority: "medium",
      status: "pending",
      subtasks: [],
    };
    apiRequest
      .mockResolvedValueOnce(canonicalTask)
      .mockResolvedValueOnce(canonicalTask)
      .mockResolvedValueOnce(canonicalTask)
      .mockResolvedValueOnce({ subtasks: [{ title: "Draft outline", estimated_minutes: 15 }], warnings: [] });

    await appendSubtasks("task-1", [{ title: "Draft outline", estimatedMinutes: 15 }], session);
    await updateSubtask("task-1", "subtask-1", { completed: true }, session);
    await deleteSubtask("task-1", "subtask-1", session);
    const breakdown = await generateTaskBreakdown({
      title: "Prepare review",
      description: "Review the deck",
      dueDate: "2035-04-12",
      existingSubtasks: ["Draft outline"],
    }, session);

    expect(apiRequest.mock.calls.map(([path, options]) => [path, options.method])).toEqual([
      ["/api/tasks/task-1/subtasks", "POST"],
      ["/api/tasks/task-1/subtasks/subtask-1", "PATCH"],
      ["/api/tasks/task-1/subtasks/subtask-1", "DELETE"],
      ["/api/tasks/breakdown", "POST"],
    ]);
    expect(JSON.parse(apiRequest.mock.calls[0][1].body)).toEqual({
      subtasks: [{ title: "Draft outline", estimated_minutes: 15 }],
    });
    expect(JSON.parse(apiRequest.mock.calls[1][1].body)).toEqual({ completed: true });
    expect(JSON.parse(apiRequest.mock.calls[3][1].body)).toEqual({
      title: "Prepare review",
      description: "Review the deck",
      due_date: "2035-04-12",
      existing_subtasks: ["Draft outline"],
    });
    expect(breakdown.subtasks[0].title).toBe("Draft outline");
  });
});
