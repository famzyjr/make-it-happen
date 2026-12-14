// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
const apiModule = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  TOKEN_KEY: "make-it-happen-token",
  SessionChangedError: class SessionChangedError extends Error {
    constructor() {
      super("The authenticated session changed before this request completed.");
      this.name = "SessionChangedError";
    }
  },
}));

vi.mock("../services/authService", () => authService);
vi.mock("../services/taskService", () => taskService);
vi.mock("../services/scheduleService", () => scheduleService);
vi.mock("../services/api", () => apiModule);

import App from "../App";
import { AuthProvider } from "../context/AuthContext";
import { todayDateString } from "../components/today/timezone";

function shift(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function taskFixtures(today) {
  return [
    {
      id: "task-1",
      title: "Prepare showcase",
      description: "",
      category: "Work",
      priority: "High",
      status: "Pending",
      dueDate: today,
      estimatedMinutes: 45,
      subtasks: [
        { id: "sub-1", title: "Draft the outline", estimated_minutes: 15, position: 0, completed_at: null },
        { id: "sub-2", title: "Book the room", estimated_minutes: 10, position: 1, completed_at: "2026-12-01T08:00:00Z" },
      ],
    },
    {
      id: "task-2",
      title: "Water the plants",
      description: "",
      category: "Personal",
      priority: "Low",
      status: "In progress",
      dueDate: shift(today, -2),
      estimatedMinutes: "",
      subtasks: [],
    },
    {
      id: "task-3",
      title: "Read the handbook",
      description: "",
      category: "Education",
      priority: "Medium",
      status: "Completed",
      dueDate: "",
      estimatedMinutes: "",
      subtasks: [],
    },
  ];
}

function scheduleFixtures(today) {
  return [
    { id: "block-1", title: "Stale snapshot title", date: today, startTime: "09:00", endTime: "10:00", category: "Work", taskId: "task-1" },
    { id: "block-2", title: "Gym", date: today, startTime: "18:00", endTime: "19:00", category: "Personal", taskId: null },
    { id: "block-3", title: "Tomorrow thing", date: shift(today, 1), startTime: "09:00", endTime: "10:00", category: "Work", taskId: null },
  ];
}

const doNextFixtures = {
  items: [
    { task_id: "task-2", title: "Water the plants", reason: "Overdue. Low priority.", next_subtask: null },
    {
      task_id: "task-1",
      title: "Prepare showcase",
      reason: "Due today. High priority.",
      next_subtask: { id: "sub-1", title: "Draft the outline", estimated_minutes: 15 },
    },
  ],
};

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

function doNextEndpoints() {
  return apiModule.apiRequest.mock.calls
    .map(([endpoint]) => endpoint)
    .filter((endpoint) => String(endpoint).startsWith("/api/tasks/do-next"));
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  localStorage.setItem(apiModule.TOKEN_KEY, "token-A");
  authService.getCurrentUser.mockResolvedValue({ id: "A", name: "Account A", email: "a@example.test" });
  taskService.getTasks.mockImplementation(async () => taskFixtures(todayDateString()));
  scheduleService.getSchedules.mockImplementation(async () => scheduleFixtures(todayDateString()));
  apiModule.apiRequest.mockImplementation(async (endpoint) => {
    if (String(endpoint).startsWith("/api/tasks/do-next")) {
      return structuredClone(doNextFixtures);
    }
    throw new Error(`Unexpected endpoint ${endpoint}`);
  });
});

afterEach(() => cleanup());

describe("Today dashboard", () => {
  it("requests do-next with a valid IANA timezone and the current session", async () => {
    renderApp("/today");
    expect(await screen.findByRole("heading", { name: "Do next" })).toBeTruthy();
    expect(await screen.findByText("Due today. High priority.")).toBeTruthy();

    const endpoints = doNextEndpoints();
    expect(endpoints.length).toBeGreaterThan(0);
    const timezone = new URLSearchParams(endpoints[0].split("?")[1]).get("timezone");
    expect(() => new Intl.DateTimeFormat("en-US", { timeZone: timezone })).not.toThrow();
    const [, options] = apiModule.apiRequest.mock.calls.find(([endpoint]) =>
      String(endpoint).startsWith("/api/tasks/do-next"));
    expect(options.session.token).toBe("token-A");
  });

  it("preserves server ranking order with reasons, next steps and task links", async () => {
    renderApp("/today");
    const region = await screen.findByRole("region", { name: "Do next" });
    await within(region).findByText("Due today. High priority.");

    const firstLink = within(region).getByRole("link", { name: "Water the plants" });
    const secondLink = within(region).getByRole("link", { name: "Prepare showcase" });
    expect(firstLink.compareDocumentPosition(secondLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(firstLink.getAttribute("href")).toBe("/tasks/task-2");
    expect(secondLink.getAttribute("href")).toBe("/tasks/task-1");

    expect(within(region).getByText("Overdue. Low priority.")).toBeTruthy();
    expect(within(region).getByText("Draft the outline")).toBeTruthy();
    expect(within(region).getByText("15 min")).toBeTruthy();
    expect(within(region).getByText("No remaining subtasks — open the task to finish it.")).toBeTruthy();
  });

  it("derives progress from saved tasks without implying lifetime completions happened today", async () => {
    renderApp("/today");
    const region = await screen.findByRole("region", { name: "Progress" });
    await within(region).findByRole("progressbar", { name: "1 of 3 tasks completed" });

    const openLabel = within(region).getByText("Open tasks");
    expect(openLabel.parentElement.querySelector("dd").textContent).toBe("2");
    const completedLabel = within(region).getByText("Completed, all time");
    expect(completedLabel.parentElement.querySelector("dd").textContent).toBe("1");
    expect(within(region).getByText((_, element) =>
      element?.tagName === "P" && element.textContent === "1 of 2 subtasks done")).toBeTruthy();
    expect(screen.queryByText(/completed today/i)).toBeNull();
  });

  it("lists upcoming deadlines sorted with honest labels", async () => {
    renderApp("/today");
    const region = await screen.findByRole("region", { name: "Upcoming work" });
    await within(region).findByText("Overdue");
    const deadlines = within(region).getByRole("heading", { name: "Upcoming deadlines" }).parentElement;

    const overdueLink = within(deadlines).getByRole("link", { name: "Water the plants" });
    const todayLink = within(deadlines).getByRole("link", { name: "Prepare showcase" });
    expect(overdueLink.compareDocumentPosition(todayLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(deadlines).getByText("Due today")).toBeTruthy();
    expect(overdueLink.getAttribute("href")).toBe("/tasks/task-2");
    expect(within(deadlines).queryByText("Read the handbook")).toBeNull();
  });

  it("shows today's scheduled blocks with current linked task titles", async () => {
    renderApp("/today");
    const region = await screen.findByRole("region", { name: "Upcoming work" });
    await within(region).findByText("Gym");
    const schedule = within(region).getByRole("heading", { name: "Today's schedule" }).parentElement;

    expect(within(schedule).getByText("09:00")).toBeTruthy();
    expect(within(schedule).getByText("10:00")).toBeTruthy();
    expect(within(schedule).queryByText("Stale snapshot title")).toBeNull();
    const linked = within(schedule).getByRole("link", { name: "Prepare showcase" });
    expect(linked.getAttribute("href")).toBe("/tasks/task-1");
    expect(within(schedule).queryByText("Tomorrow thing")).toBeNull();
  });

  it("handles empty recommendations and an empty workspace", async () => {
    apiModule.apiRequest.mockResolvedValue({ items: [] });
    taskService.getTasks.mockResolvedValue([]);
    scheduleService.getSchedules.mockResolvedValue([]);
    renderApp("/today");

    expect(await screen.findByText("Nothing recommended right now")).toBeTruthy();
    expect(await screen.findByText("No tasks to measure yet")).toBeTruthy();
    expect(await screen.findByText("No upcoming deadlines")).toBeTruthy();
    expect(await screen.findByText("Nothing scheduled today")).toBeTruthy();
  });

  it("recovers from a failed recommendation request", async () => {
    apiModule.apiRequest.mockRejectedValue(new Error("Recommendations could not be retrieved."));
    renderApp("/today");

    expect(await screen.findByText("Recommendations could not be retrieved.")).toBeTruthy();
    apiModule.apiRequest.mockResolvedValue(structuredClone(doNextFixtures));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Due today. High priority.")).toBeTruthy();
  });

  it("links capture shortcuts to the existing capture route", async () => {
    renderApp("/today");
    await screen.findByRole("heading", { name: "Today", level: 1 });

    const region = screen.getByRole("region", { name: "Capture what's on your mind" });
    expect(within(region).getByRole("link", { name: /capture what's on your mind/i }).getAttribute("href")).toBe("/capture");
    for (const mode of ["text", "camera", "image", "pdf"]) {
      const link = within(region).getByRole("link", { name: new RegExp(mode, "i") });
      expect(link.getAttribute("href")).toBe(`/capture?mode=${mode}`);
    }

    fireEvent.click(within(region).getByRole("link", { name: /pdf/i }));
    expect(await screen.findByRole("heading", { name: "Capture", exact: true })).toBeTruthy();
    expect(screen.getByLabelText("Current URL").textContent).toBe("/capture?mode=pdf");
  });

  it("stacks capture, do-next, progress and upcoming in order and widens on desktop", async () => {
    renderApp("/today");
    await screen.findByRole("heading", { name: "Today", level: 1 });
    await screen.findByText("Due today. High priority.");

    const sections = ["Capture what's on your mind", "Do next", "Progress", "Upcoming work"]
      .map((name) => screen.getByRole("region", { name }));
    for (let i = 1; i < sections.length; i += 1) {
      expect(sections[i - 1].compareDocumentPosition(sections[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    const doNext = sections[1];
    expect(doNext.className).toMatch(/lg:col-span-2/);
    expect(doNext.parentElement.className).toMatch(/lg:grid-cols-3/);
    const shortcuts = sections[0].querySelector("div.grid");
    expect(shortcuts.className).toMatch(/grid-cols-2/);
    expect(shortcuts.className).toMatch(/lg:grid-cols-4/);
  });

  it("navigates from a recommendation to its task", async () => {
    renderApp("/today");
    const region = await screen.findByRole("region", { name: "Do next" });
    await within(region).findByText("Due today. High priority.");

    fireEvent.click(within(region).getByRole("link", { name: "Prepare showcase" }));
    expect(await screen.findByRole("heading", { name: "Prepare showcase" })).toBeTruthy();
    expect(screen.getByLabelText("Current URL").textContent).toBe("/tasks/task-1");
  });
});
