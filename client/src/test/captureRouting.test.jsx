// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const authService = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  loginUser: vi.fn(),
  registerUser: vi.fn(),
  logoutUser: vi.fn(),
}));
const taskService = vi.hoisted(() => ({
  getTasks: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
}));
const scheduleService = vi.hoisted(() => ({
  getSchedules: vi.fn(),
  createSchedule: vi.fn(),
  approveScheduleProposal: vi.fn(),
  updateSchedule: vi.fn(),
  deleteSchedule: vi.fn(),
  deleteAllSchedules: vi.fn(),
}));

vi.mock("../services/authService", () => authService);
vi.mock("../services/taskService", () => taskService);
vi.mock("../services/scheduleService", () => scheduleService);

import App from "../App";
import { AuthProvider } from "../context/AuthContext";
import { TOKEN_KEY } from "../services/api";

function renderApp(path) {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </StrictMode>
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  authService.getCurrentUser.mockResolvedValue({
    id: "A",
    name: "Account A",
    email: "a@example.test",
  });
  authService.loginUser.mockResolvedValue({
    access_token: "token-A",
    user: { id: "A", name: "Account A", email: "a@example.test" },
  });
  authService.registerUser.mockResolvedValue({
    access_token: "token-A",
    user: { id: "A", name: "Account A", email: "a@example.test" },
  });
  authService.logoutUser.mockResolvedValue(null);
  taskService.getTasks.mockResolvedValue([]);
  taskService.createTask.mockImplementation(async (task) => ({
    ...task,
    id: "created-task",
    category: "personal",
    priority: "medium",
    status: "pending",
    subtasks: [],
  }));
  taskService.updateTask.mockResolvedValue({});
  taskService.deleteTask.mockResolvedValue(null);
  scheduleService.getSchedules.mockResolvedValue([]);
  scheduleService.createSchedule.mockResolvedValue({
    id: "schedule-1",
    title: "Event",
    date: "2026-12-15",
    start_time: "09:00",
    end_time: "10:00",
    category: "Personal",
  });
  scheduleService.approveScheduleProposal.mockResolvedValue({ items: [] });
  scheduleService.updateSchedule.mockResolvedValue({});
  scheduleService.deleteSchedule.mockResolvedValue(null);
  scheduleService.deleteAllSchedules.mockResolvedValue(null);
});

afterEach(() => cleanup());

describe("protected Capture integrations", () => {
  it("does not render the Capture route or request private data before authentication", async () => {
    renderApp("/capture");

    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByLabelText("What do you want to remember?")).toBeNull();
    expect(taskService.getTasks).not.toHaveBeenCalled();
    expect(scheduleService.getSchedules).not.toHaveBeenCalled();
  });

  it("mounts the standalone Capture route beneath the authenticated session boundary", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApp("/capture");

    expect(await screen.findByLabelText("What do you want to remember?")).toBeTruthy();
    expect(taskService.getTasks.mock.calls.some(([session]) => session.token === "token-A")).toBe(true);
    expect(scheduleService.getSchedules.mock.calls.some(([session]) => session.token === "token-A")).toBe(true);
  });

  it("keeps the TasksPanel Capture tab session-scoped and uses its captured session for conversion", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApp("/dashboard");

    const captureTab = await screen.findByRole("button", { name: "Capture" });
    fireEvent.click(captureTab);
    fireEvent.change(screen.getByLabelText("What do you want to remember?"), {
      target: { value: "Tab capture" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Capture item" }));
    expect(screen.getByText("Tab capture")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add to tasks" }));

    await waitFor(() => expect(taskService.createTask).toHaveBeenCalledOnce());
    expect(taskService.createTask.mock.calls[0][1].token).toBe("token-A");
    expect(screen.queryByText("Tab capture")).toBeNull();
  });
});
