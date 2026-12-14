// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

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

function CurrentPath() {
  const { pathname, search } = useLocation();
  return <output aria-label="Current URL">{pathname}{search}</output>;
}

function renderApp(path) {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
          <CurrentPath />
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
    await waitFor(() => {
      expect(taskService.getTasks.mock.calls.some(([session]) => session.token === "token-A")).toBe(true);
      expect(scheduleService.getSchedules.mock.calls.some(([session]) => session.token === "token-A")).toBe(true);
    });
  });

  it("confirms a manual Capture draft with the active session and exposes the saved task in Calendar", async () => {
    const savedTasks = [];
    taskService.getTasks.mockImplementation(async () => [...savedTasks]);
    taskService.createTask.mockImplementationOnce(async (task) => {
      const saved = { ...task, id: "confirmed-task" };
      savedTasks.push(saved);
      return saved;
    });
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApp("/dashboard");

    fireEvent.click(await screen.findByRole("button", { name: "Tasks panel" }));
    expect(screen.queryByRole("button", { name: "Capture" })).toBeNull();
    fireEvent.click(screen.getAllByRole("link", { name: "Capture" })[0]);
    fireEvent.change(screen.getByLabelText("What do you want to remember?"), {
      target: { value: "Prepare the demo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Capture item" }));
    expect(taskService.createTask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save this task" }));

    await waitFor(() => expect(taskService.createTask).toHaveBeenCalledOnce());
    expect(taskService.createTask.mock.calls[0][1].token).toBe("token-A");
    await screen.findByText("1 task saved to My Tasks.");
    fireEvent.click(screen.getAllByRole("link", { name: "Calendar" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Tasks panel" }));
    expect(await screen.findByRole("link", { name: "Prepare the demo" })).toBeTruthy();
  });
});

describe("frontend foundation routes", () => {
  it("defaults to Today after sign-in", async () => {
    renderApp("/login");
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "a@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
    expect(screen.getByLabelText("Current URL").textContent).toBe("/today");
  });

  it("defaults to Today after registration", async () => {
    renderApp("/register");
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Account A" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "a@example.test" } });
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "Password1" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "Password1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
  });

  it("returns the next account to Today after signing out from settings", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    authService.loginUser.mockResolvedValueOnce({
      access_token: "token-B",
      user: { id: "B", name: "Account B", email: "b@example.test" },
    });
    renderApp("/settings");
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    const signIn = await screen.findByRole("button", { name: "Sign in" });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "b@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password1" } });
    fireEvent.click(signIn);

    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
    expect(authService.logoutUser).toHaveBeenCalledWith("token-A");
    expect(localStorage.getItem(TOKEN_KEY)).toBe("token-B");
  });

  it("protects a task deep link and restores it after sign-in", async () => {
    taskService.getTasks.mockResolvedValue([{
      id: "account-task", title: "Review the slides", status: "Pending", category: "Work", priority: "Medium",
    }]);
    renderApp("/tasks/account-task?from=bookmark");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Primary navigation" })).toBeNull();
    expect(taskService.getTasks).not.toHaveBeenCalled();
    expect(scheduleService.getSchedules).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "a@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Review the slides" })).toBeTruthy();
    expect(screen.getByLabelText("Current URL").textContent).toBe("/tasks/account-task?from=bookmark");
    for (const link of screen.getAllByRole("link", { name: "My Tasks" })) {
      expect(link.getAttribute("aria-current")).toBe("page");
    }
  });

  it("uses equivalent route-based navigation in both shell layouts", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();

    const navigation = screen.getAllByRole("navigation", { name: "Primary navigation" });
    expect(navigation).toHaveLength(2);
    for (const group of navigation) {
      expect([...group.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual([
        "/today", "/tasks", "/capture", "/calendar",
      ]);
    }

    fireEvent.click(navigation[1].querySelector('a[href="/capture"]'));
    expect(await screen.findByRole("heading", { name: "Capture", exact: true })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(navigation[0].querySelector('a[href="/capture"]').getAttribute("aria-current")).toBe("page");
  });

  it("redirects the protected legacy dashboard URL to the working calendar", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApp("/dashboard");
    expect(await screen.findByRole("heading", { name: "Calendar", exact: true, level: 1 })).toBeTruthy();
    expect(screen.getByLabelText("Current URL").textContent).toBe("/calendar");
    expect(screen.getByRole("navigation", { name: "Planner tools" })).toBeTruthy();
  });

  it("signs out locally from account settings before remote confirmation", async () => {
    authService.logoutUser.mockImplementationOnce(() => new Promise(() => {}));
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApp("/today");
    const [account] = await screen.findAllByRole("link", { name: "Account settings" });
    fireEvent.click(account);
    expect(await screen.findByText("a@example.test")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Primary navigation" })).toBeNull();
    expect(screen.getByRole("status", { name: "" }).textContent).toMatch(/signed out locally/);
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(authService.logoutUser).toHaveBeenCalledWith("token-A");
  });
});
