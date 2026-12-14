// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const taskState = vi.hoisted(() => ({
  session: { token: "token-A", signal: new AbortController().signal, isCurrent: () => true },
  tasks: [],
  replaceTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  toggleTask: vi.fn(),
  refreshTasks: vi.fn(),
}));

const taskService = vi.hoisted(() => ({
  appendSubtasks: vi.fn(),
  updateSubtask: vi.fn(),
  deleteSubtask: vi.fn(),
  generateTaskBreakdown: vi.fn(),
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ session: taskState.session }),
}));
vi.mock("../context/ScheduleContext", () => ({
  useSchedule: () => ({
    scheduleBlocks: [],
    refreshSchedules: vi.fn(),
  }),
}));
vi.mock("../context/TaskContext", () => ({
  useTasks: () => ({
    tasks: taskState.tasks,
    isTasksLoading: false,
    taskError: "",
    refreshTasks: taskState.refreshTasks,
    updateTask: taskState.updateTask,
    deleteTask: taskState.deleteTask,
    toggleTask: taskState.toggleTask,
    replaceTask: taskState.replaceTask,
  }),
}));
vi.mock("../services/taskService", () => taskService);

import TaskDetailsPage from "../pages/TaskDetailsPage";

afterEach(() => cleanup());

describe("confirmed task workflows", () => {
  it("shows canonical subtask progress and completes a subtask independently", async () => {
    taskState.tasks = [{
      id: "task-1",
      title: "Prepare review",
      description: "Review the final deck",
      category: "Work",
      priority: "High",
      status: "Pending",
      dueDate: "2026-12-15",
      estimatedMinutes: 45,
      subtasks: [{
        id: "subtask-1",
        title: "Check citations",
        estimated_minutes: 15,
        completed_at: null,
      }],
    }];
    const completedTask = {
      ...taskState.tasks[0],
      subtasks: [{ ...taskState.tasks[0].subtasks[0], completed_at: "2026-12-14T10:00:00Z" }],
    };
    taskService.updateSubtask.mockResolvedValue(completedTask);

    render(
      <MemoryRouter initialEntries={["/tasks/task-1"]}>
        <Routes>
          <Route path="/tasks/:id" element={<TaskDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("Prepare review")).toBeTruthy();
    expect(screen.getByText(/0\/1 complete/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark Check citations as complete" }));

    await waitFor(() => expect(taskService.updateSubtask).toHaveBeenCalledWith(
      "task-1",
      "subtask-1",
      { completed: true },
      taskState.session
    ));
    expect(taskState.replaceTask).toHaveBeenCalledWith(completedTask);
  });

  it("keeps AI suggestions as suggestions until the user appends selected steps", async () => {
    taskState.tasks = [{
      id: "task-1",
      title: "Prepare review",
      description: "",
      category: "Work",
      priority: "Medium",
      status: "Pending",
      dueDate: "",
      estimatedMinutes: "",
      subtasks: [],
    }];
    taskService.generateTaskBreakdown.mockResolvedValue({
      subtasks: [{ title: "Draft the outline", estimated_minutes: 20 }],
      warnings: [],
    });
    taskService.appendSubtasks.mockResolvedValue({
      ...taskState.tasks[0],
      subtasks: [{ id: "subtask-2", title: "Draft the outline", estimated_minutes: 20, completed_at: null }],
    });

    render(
      <MemoryRouter initialEntries={["/tasks/task-1"]}>
        <Routes>
          <Route path="/tasks/:id" element={<TaskDetailsPage />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Generate suggestions" }));
    const suggestion = await screen.findByText("Draft the outline");
    expect(suggestion).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Append selected" }));

    await waitFor(() => expect(taskService.appendSubtasks).toHaveBeenCalledWith(
      "task-1",
      [{ title: "Draft the outline", estimatedMinutes: 20 }],
      taskState.session
    ));
  });
});
