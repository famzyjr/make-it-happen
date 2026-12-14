import { describe, expect, it } from "vitest";
import {
  computeProgress,
  describeDueDate,
  formatEstimate,
  getTodaysBlocks,
  getUpcomingDeadlines,
  isSubtaskCompleted,
  resolveBlockTitle,
} from "./todayStats";

const TODAY = "2026-12-14";

function task(overrides = {}) {
  return {
    id: "task-1",
    title: "Task",
    status: "Pending",
    dueDate: "",
    subtasks: [],
    ...overrides,
  };
}

describe("computeProgress", () => {
  it("derives task and subtask counts from saved records", () => {
    const tasks = [
      task({
        id: "open",
        subtasks: [
          { id: "s1", title: "Todo", completed_at: null },
          { id: "s2", title: "Done", completed_at: "2026-12-01T08:00:00Z" },
        ],
      }),
      task({ id: "done", status: "Completed", subtasks: [] }),
      task({ id: "other", status: "In progress" }),
    ];

    expect(computeProgress(tasks)).toEqual({
      totalTasks: 3,
      completedTasks: 1,
      openTasks: 2,
      totalSubtasks: 2,
      completedSubtasks: 1,
      openSubtasks: 1,
    });
  });

  it("counts nothing for an empty or missing list", () => {
    expect(computeProgress([])).toMatchObject({ totalTasks: 0, completedTasks: 0, totalSubtasks: 0 });
    expect(computeProgress(null)).toMatchObject({ totalTasks: 0, completedTasks: 0, totalSubtasks: 0 });
  });

  it("treats tasks without a subtask array as having none", () => {
    expect(computeProgress([task({ subtasks: undefined })])).toMatchObject({
      totalTasks: 1,
      totalSubtasks: 0,
    });
  });
});

describe("isSubtaskCompleted", () => {
  it("reads backend and frontend completion shapes", () => {
    expect(isSubtaskCompleted({ completed_at: "2026-12-01T08:00:00Z" })).toBe(true);
    expect(isSubtaskCompleted({ completedAt: "2026-12-01T08:00:00Z" })).toBe(true);
    expect(isSubtaskCompleted({ completed: true })).toBe(true);
    expect(isSubtaskCompleted({ completed_at: null })).toBe(false);
    expect(isSubtaskCompleted({})).toBe(false);
    expect(isSubtaskCompleted(null)).toBe(false);
  });
});

describe("describeDueDate", () => {
  it("labels overdue, today, tomorrow and later dates", () => {
    expect(describeDueDate("2026-12-13", TODAY)).toEqual({ relation: "overdue", label: "Overdue" });
    expect(describeDueDate(TODAY, TODAY)).toEqual({ relation: "today", label: "Due today" });
    expect(describeDueDate("2026-12-15", TODAY)).toEqual({ relation: "tomorrow", label: "Due tomorrow" });
    const later = describeDueDate("2026-12-20", TODAY);
    expect(later.relation).toBe("upcoming");
    expect(later.label).toMatch(/^Due /);
  });
});

describe("getUpcomingDeadlines", () => {
  it("keeps unfinished dated tasks sorted by due date", () => {
    const tasks = [
      task({ id: "later", dueDate: "2026-12-20" }),
      task({ id: "done", status: "Completed", dueDate: "2026-12-10" }),
      task({ id: "undated", dueDate: "" }),
      task({ id: "soon", dueDate: "2026-12-14" }),
      task({ id: "overdue", dueDate: "2026-12-01" }),
    ];

    const deadlines = getUpcomingDeadlines(tasks, TODAY);
    expect(deadlines.map((entry) => entry.task.id)).toEqual(["overdue", "soon", "later"]);
    expect(deadlines[0]).toMatchObject({ dueDate: "2026-12-01", relation: "overdue" });
  });

  it("supports backend-shaped due dates and honours the limit", () => {
    const tasks = [
      task({ id: "a", dueDate: undefined, due_date: "2026-12-16" }),
      task({ id: "b", dueDate: undefined, due_date: "2026-12-17" }),
    ];

    expect(getUpcomingDeadlines(tasks, TODAY, 1)).toHaveLength(1);
    expect(getUpcomingDeadlines(tasks, TODAY)[0].task.id).toBe("a");
  });
});

describe("getTodaysBlocks", () => {
  it("keeps only today's blocks sorted by start time", () => {
    const blocks = [
      { id: "late", date: TODAY, startTime: "14:00", endTime: "15:00" },
      { id: "other-day", date: "2026-12-15", startTime: "09:00", endTime: "10:00" },
      { id: "early", date: TODAY, startTime: "09:00", endTime: "10:00" },
    ];

    expect(getTodaysBlocks(blocks, TODAY).map((block) => block.id)).toEqual(["early", "late"]);
  });
});

describe("resolveBlockTitle", () => {
  it("prefers the current linked task title and falls back to the stored title", () => {
    const tasks = [task({ id: "task-9", title: "Current title" })];

    expect(resolveBlockTitle({ title: "Snapshot", taskId: "task-9" }, tasks)).toEqual({
      title: "Current title",
      taskId: "task-9",
    });
    expect(resolveBlockTitle({ title: "Snapshot", taskId: "missing" }, tasks)).toEqual({
      title: "Snapshot",
      taskId: null,
    });
    expect(resolveBlockTitle({ title: "Standalone", taskId: null }, tasks)).toEqual({
      title: "Standalone",
      taskId: null,
    });
  });
});

describe("formatEstimate", () => {
  it("formats minute estimates for display", () => {
    expect(formatEstimate(15)).toBe("15 min");
    expect(formatEstimate(60)).toBe("1 h");
    expect(formatEstimate(90)).toBe("1 h 30 min");
    expect(formatEstimate(null)).toBe("");
    expect(formatEstimate("")).toBe("");
  });
});
