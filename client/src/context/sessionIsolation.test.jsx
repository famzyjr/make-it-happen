// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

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

import { AuthProvider, useAuth } from "./AuthContext";
import { useTasks } from "./TaskContext";
import { useSchedule } from "./ScheduleContext";
import SessionBoundary from "./SessionBoundary";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function task(id, title) {
  return { id, title, status: "Pending", category: "Personal" };
}

function schedule(id, title) {
  return {
    id,
    title,
    date: "2026-12-15",
    startTime: "09:00",
    endTime: "10:00",
    category: "Personal",
    taskId: id,
  };
}

function AuthControls() {
  const { login, logout } = useAuth();

  return (
    <nav>
      <button onClick={() => void login({ email: "a@example.test" }).catch(() => {})}>
        Login A
      </button>
      <button onClick={() => void login({ email: "b@example.test" }).catch(() => {})}>
        Login B
      </button>
      <button onClick={() => void logout()}>Logout</button>
    </nav>
  );
}

function Workspace() {
  const { user, session } = useAuth();
  const { tasks, isTasksLoading, taskError, addTask, updateTask, deleteTask } = useTasks();
  const {
    scheduleBlocks,
    isLoadingSchedules,
    scheduleError,
    addScheduleBlock,
    addScheduleBlocks,
    updateScheduleBlock,
    deleteScheduleBlock,
    clearSchedule,
  } = useSchedule();

  const proposal = [{
    title: "AI A event",
    date: "2026-12-15",
    start_time: "11:00",
    end_time: "12:00",
  }];

  return (
    <section>
      <p data-testid="owner">{user?.id}</p>
      <p data-testid="session">{session?.id}</p>
      <p data-testid="tasks-loading">{String(isTasksLoading)}</p>
      <p data-testid="schedules-loading">{String(isLoadingSchedules)}</p>
      <p data-testid="task-error">{taskError}</p>
      <p data-testid="schedule-error">{scheduleError}</p>
      <ul aria-label="tasks">{tasks.map((item) => <li key={item.id}>{item.title}</li>)}</ul>
      <ul aria-label="schedules">{scheduleBlocks.map((item) => <li key={item.id}>{item.title}</li>)}</ul>
      <button onClick={() => void addTask({ title: "Created A task", category: "Personal" })}>Create task</button>
      <button onClick={() => void updateTask("A-task", { title: "Updated A task" })}>Update task</button>
      <button onClick={() => void deleteTask("A-task")}>Delete task</button>
      <button onClick={() => void addScheduleBlock(schedule("created-A", "Created A event"))}>Create schedule</button>
      <button onClick={() => void addScheduleBlocks(proposal)}>Approve AI proposal</button>
      <button onClick={() => void updateScheduleBlock("A-event", { title: "Updated A event" })}>Update schedule</button>
      <button onClick={() => void deleteScheduleBlock("A-event")}>Delete schedule</button>
      <button onClick={() => void clearSchedule()}>Delete all schedules</button>
    </section>
  );
}

function TestApplication() {
  return (
    <AuthProvider>
      <AuthControls />
      <SessionBoundary>
        <Workspace />
      </SessionBoundary>
    </AuthProvider>
  );
}

function renderApplication() {
  return render(
    <StrictMode>
      <TestApplication />
    </StrictMode>
  );
}

async function loginAs(account) {
  fireEvent.click(screen.getByRole("button", { name: `Login ${account}` }));
  await waitFor(() => expect(screen.getByTestId("owner").textContent).toBe(account));
}

async function switchToB() {
  fireEvent.click(screen.getByRole("button", { name: "Logout" }));
  await waitFor(() => expect(screen.queryByTestId("owner")).toBeNull());
  await loginAs("B");
  await waitFor(() => expect(screen.getByText("B task")).toBeTruthy());
  await waitFor(() => expect(screen.getByText("B event")).toBeTruthy());
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  authService.getCurrentUser.mockImplementation(async (token) => ({
    id: token.endsWith("A") ? "A" : "B",
    name: `Account ${token.slice(-1)}`,
  }));
  authService.loginUser.mockImplementation(async ({ email }) => {
    const account = email.startsWith("a") ? "A" : "B";
    return { access_token: `token-${account}`, user: { id: account, name: `Account ${account}` } };
  });
  authService.logoutUser.mockResolvedValue(null);
  taskService.getTasks.mockImplementation(async (session) => [task(`${session.userId}-task`, `${session.userId} task`)]);
  taskService.createTask.mockImplementation(async (value) => task("created", value.title));
  taskService.updateTask.mockImplementation(async (id, changes) => task(id, changes.title));
  taskService.deleteTask.mockResolvedValue(null);
  scheduleService.getSchedules.mockImplementation(async (session) => [schedule(`${session.userId}-event`, `${session.userId} event`)]);
  scheduleService.createSchedule.mockImplementation(async (value) => value);
  scheduleService.approveScheduleProposal.mockImplementation(async (items) => items.map((item, index) => schedule(`approved-${index}`, item.title)));
  scheduleService.updateSchedule.mockImplementation(async (id, changes) => schedule(id, changes.title));
  scheduleService.deleteSchedule.mockResolvedValue(null);
  scheduleService.deleteAllSchedules.mockResolvedValue(null);
});

afterEach(() => cleanup());

describe("session-scoped task and schedule providers", () => {
  it("does not flash Account A data while Account B's session is being established", async () => {
    renderApplication();
    await loginAs("A");
    await waitFor(() => expect(taskService.getTasks).toHaveBeenCalled());
    await waitFor(() => expect(scheduleService.getSchedules).toHaveBeenCalled());
    expect(screen.getByText("A task")).toBeTruthy();
    expect(screen.getByText("A event")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    expect(screen.queryByTestId("owner")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Login B" }));

    await waitFor(() => expect(screen.getByTestId("owner").textContent).toBe("B"));
    expect(screen.queryByText("A task")).toBeNull();
    expect(screen.queryByText("A event")).toBeNull();
  });

  it("ignores delayed A list responses and failures after B is active, even when mocks ignore abort", async () => {
    const delayedTasks = deferred();
    const delayedSchedules = deferred();
    taskService.getTasks.mockImplementation((session) =>
      session.token === "token-A"
        ? delayedTasks.promise
        : Promise.resolve([task("B-task", "B task")])
    );
    scheduleService.getSchedules.mockImplementation((session) =>
      session.token === "token-A"
        ? delayedSchedules.promise
        : Promise.resolve([schedule("B-event", "B event")])
    );

    renderApplication();
    await loginAs("A");
    await waitFor(() => expect(taskService.getTasks).toHaveBeenCalled());
    await switchToB();

    delayedTasks.resolve([task("A-task", "A secret task")]);
    delayedSchedules.resolve([schedule("A-event", "A secret event")]);

    await waitFor(() => expect(screen.getByTestId("tasks-loading").textContent).toBe("false"));
    await waitFor(() => expect(screen.getByTestId("schedules-loading").textContent).toBe("false"));
    expect(screen.queryByText("A secret task")).toBeNull();
    expect(screen.queryByText("A secret event")).toBeNull();
    expect(screen.getByText("B task")).toBeTruthy();
    expect(screen.getByText("B event")).toBeTruthy();
    expect(screen.getByTestId("task-error").textContent).toBe("");
    expect(screen.getByTestId("schedule-error").textContent).toBe("");
  });

  it("ignores delayed task and schedule list failures after B is active", async () => {
    const delayedTasks = deferred();
    const delayedSchedules = deferred();
    taskService.getTasks.mockImplementation((session) =>
      session.token === "token-A"
        ? delayedTasks.promise
        : Promise.resolve([task("B-task", "B task")])
    );
    scheduleService.getSchedules.mockImplementation((session) =>
      session.token === "token-A"
        ? delayedSchedules.promise
        : Promise.resolve([schedule("B-event", "B event")])
    );

    renderApplication();
    await loginAs("A");
    await waitFor(() => expect(taskService.getTasks).toHaveBeenCalled());
    await switchToB();

    delayedTasks.reject(new Error("A stale task failure"));
    delayedSchedules.reject(new Error("A stale schedule failure"));

    await waitFor(() => expect(screen.getByTestId("tasks-loading").textContent).toBe("false"));
    await waitFor(() => expect(screen.getByTestId("schedules-loading").textContent).toBe("false"));
    expect(screen.getByText("B task")).toBeTruthy();
    expect(screen.getByText("B event")).toBeTruthy();
    expect(screen.getByTestId("task-error").textContent).toBe("");
    expect(screen.getByTestId("schedule-error").textContent).toBe("");
  });

  it.each([
    ["Create schedule", "createSchedule", () => schedule("created-A", "Created A event")],
    ["Approve AI proposal", "approveScheduleProposal", () => [schedule("approved-A", "AI A event")]],
    ["Update schedule", "updateSchedule", () => schedule("A-event", "Updated A event")],
    ["Delete schedule", "deleteSchedule", () => null],
    ["Delete all schedules", "deleteAllSchedules", () => null],
  ])("does not apply a delayed A %s response to B", async (button, method, makeResult) => {
    const pending = deferred();
    scheduleService[method].mockImplementation((...args) => {
      const requestSession = args.find((value) => value?.token);
      return requestSession?.token === "token-A" ? pending.promise : Promise.resolve(null);
    });

    renderApplication();
    await loginAs("A");
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(scheduleService[method]).toHaveBeenCalled());
    await switchToB();

    pending.resolve(makeResult());
    await waitFor(() => expect(screen.getByText("B event")).toBeTruthy());
    expect(screen.queryByText(/A event|Created A|AI A|Updated A/)).toBeNull();
    expect(screen.getByTestId("schedule-error").textContent).toBe("");
    const requestSession = scheduleService[method].mock.calls[0].find((value) => value?.token);
    expect(requestSession.token).toBe("token-A");
  });

  it.each([
    ["Create task", "createTask", () => task("created-A", "Created A task"), (args) => args[1]],
    ["Update task", "updateTask", () => task("A-task", "Updated A task"), (args) => args[2]],
    ["Delete task", "deleteTask", () => null, (args) => args[1]],
  ])("does not apply a delayed A %s response to B", async (button, method, makeResult, getSession) => {
    const pending = deferred();
    taskService[method].mockImplementation((...args) =>
      getSession(args)?.token === "token-A" ? pending.promise : Promise.resolve(null)
    );

    renderApplication();
    await loginAs("A");
    fireEvent.click(screen.getByRole("button", { name: button }));
    await waitFor(() => expect(taskService[method]).toHaveBeenCalled());
    await switchToB();

    pending.resolve(makeResult());
    await waitFor(() => expect(screen.getByText("B task")).toBeTruthy());
    expect(screen.queryByText(/A task|Created A|Updated A/)).toBeNull();
    const requestSession = getSession(taskService[method].mock.calls[0]);
    expect(requestSession.token).toBe("token-A");
  });

  it("rejects delayed callbacks across same-account reauthentication", async () => {
    const pendingCreate = deferred();
    scheduleService.createSchedule.mockReturnValue(pendingCreate.promise);

    renderApplication();
    await loginAs("A");
    await waitFor(() => expect(screen.getByText("A event")).toBeTruthy());
    const previousSession = screen.getByTestId("session").textContent;
    fireEvent.click(screen.getByRole("button", { name: "Create schedule" }));
    await waitFor(() => expect(scheduleService.createSchedule).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => expect(screen.queryByTestId("owner")).toBeNull());
    await loginAs("A");
    await waitFor(() => expect(screen.getByText("A event")).toBeTruthy());
    expect(screen.getByTestId("session").textContent).not.toBe(previousSession);

    pendingCreate.resolve(schedule("late-A-create", "Late A create"));
    await waitFor(() => expect(screen.getByText("A event")).toBeTruthy());
    expect(screen.queryByText("Late A create")).toBeNull();
  });

  it("keeps server-persisted B tasks and schedules available after a fresh session load", async () => {
    renderApplication();
    await loginAs("B");
    await waitFor(() => expect(screen.getByText("B task")).toBeTruthy());
    await waitFor(() => expect(screen.getByText("B event")).toBeTruthy());
    expect(taskService.getTasks.mock.calls.at(-1)[0].token).toBe("token-B");
    expect(scheduleService.getSchedules.mock.calls.at(-1)[0].token).toBe("token-B");
  });
});
