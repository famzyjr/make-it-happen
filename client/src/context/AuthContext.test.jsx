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
  getTasks: vi.fn(async () => []),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
}));
const scheduleService = vi.hoisted(() => ({
  getSchedules: vi.fn(async () => []),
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
import SessionBoundary from "./SessionBoundary";
import { TOKEN_KEY } from "../services/api";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function makeUser(id) {
  return { id, name: `Account ${id}`, email: `${id}@example.test` };
}

function TestApplication() {
  const auth = useAuth();

  return (
    <>
      <output data-testid="auth-status">{auth.authStatus}</output>
      <output data-testid="user-id">{auth.user?.id || "none"}</output>
      <output data-testid="session-id">{auth.session?.id || "none"}</output>
      <output data-testid="logout-status">{auth.logoutStatus?.status || "none"}</output>
      <button onClick={() => void auth.login({ email: "a@example.test" }).catch(() => {})}>
        Login A
      </button>
      <button onClick={() => void auth.login({ email: "b@example.test" }).catch(() => {})}>
        Login B
      </button>
      <button onClick={() => void auth.register({ email: "c@example.test" }).catch(() => {})}>
        Register C
      </button>
      <button onClick={() => void auth.logout()}>Logout</button>
      <SessionBoundary>
        <p data-testid="private-workspace">Private {auth.user?.id}</p>
      </SessionBoundary>
    </>
  );
}

function renderApplication() {
  return render(
    <StrictMode>
      <AuthProvider>
        <TestApplication />
      </AuthProvider>
    </StrictMode>
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  authService.getCurrentUser.mockImplementation(async (token) =>
    makeUser(token.replace("token-", ""))
  );
  authService.loginUser.mockImplementation(async ({ email }) => {
    const id = email.startsWith("b") ? "B" : "A";
    return { access_token: `token-${id}`, user: makeUser(id) };
  });
  authService.registerUser.mockResolvedValue({
    access_token: "token-C",
    user: makeUser("C"),
  });
  authService.logoutUser.mockResolvedValue(null);
  taskService.getTasks.mockResolvedValue([]);
  scheduleService.getSchedules.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AuthProvider session transitions", () => {
  it("does not mount authenticated providers or issue sensitive requests when unauthenticated", async () => {
    renderApplication();

    await waitFor(() => expect(screen.getByTestId("auth-status").textContent).toBe("anonymous"));
    expect(screen.queryByTestId("private-workspace")).toBeNull();
    expect(taskService.getTasks).not.toHaveBeenCalled();
    expect(scheduleService.getSchedules).not.toHaveBeenCalled();
  });

  it("ignores delayed hydration after a newer login, even when the old request ignores abort", async () => {
    const oldHydration = deferred();
    localStorage.setItem(TOKEN_KEY, "token-A");
    authService.getCurrentUser.mockImplementation((token) =>
      token === "token-A" ? oldHydration.promise : Promise.resolve(makeUser("B"))
    );

    renderApplication();
    fireEvent.click(screen.getByRole("button", { name: "Login B" }));

    await waitFor(() => expect(screen.getByTestId("user-id").textContent).toBe("B"));
    oldHydration.resolve(makeUser("A"));

    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("token-B"));
    expect(screen.getByTestId("user-id").textContent).toBe("B");
    expect(screen.getByTestId("private-workspace").textContent).toBe("Private B");
  });

  it("immediately clears local data on logout and reports failed remote revocation", async () => {
    const revocation = deferred();
    localStorage.setItem(TOKEN_KEY, "token-A");
    authService.logoutUser.mockReturnValue(revocation.promise);

    renderApplication();
    await screen.findByTestId("private-workspace");
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));

    expect(screen.queryByTestId("private-workspace")).toBeNull();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
    expect(authService.logoutUser).toHaveBeenCalledWith("token-A");

    revocation.reject(new Error("revocation unavailable"));
    await waitFor(() => expect(screen.getByTestId("logout-status").textContent).toBe("unconfirmed"));
    expect(screen.getByTestId("auth-status").textContent).toBe("anonymous");
  });

  it("does not let a delayed logout remove or clear a subsequently established session", async () => {
    const revocation = deferred();
    localStorage.setItem(TOKEN_KEY, "token-A");
    authService.logoutUser.mockReturnValue(revocation.promise);

    renderApplication();
    await screen.findByTestId("private-workspace");
    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    fireEvent.click(screen.getByRole("button", { name: "Login B" }));

    await waitFor(() => expect(screen.getByTestId("user-id").textContent).toBe("B"));
    revocation.reject(new Error("late revocation failure"));

    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("token-B"));
    expect(screen.getByTestId("user-id").textContent).toBe("B");
    expect(screen.getByTestId("logout-status").textContent).toBe("none");
  });

  it("creates a new identity for same-account reauthentication", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApplication();
    await screen.findByText("Private A");
    const previousSession = screen.getByTestId("session-id").textContent;

    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => expect(screen.queryByTestId("private-workspace")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Login A" }));

    await waitFor(() => expect(screen.getByTestId("user-id").textContent).toBe("A"));
    expect(screen.getByTestId("session-id").textContent).not.toBe(previousSession);
    expect(localStorage.getItem(TOKEN_KEY)).toBe("token-A");
  });

  it("does not let a delayed registration overwrite a newer login", async () => {
    const registration = deferred();
    authService.registerUser.mockReturnValue(registration.promise);
    renderApplication();

    fireEvent.click(screen.getByRole("button", { name: "Register C" }));
    fireEvent.click(screen.getByRole("button", { name: "Login B" }));
    await waitFor(() => expect(screen.getByTestId("user-id").textContent).toBe("B"));

    registration.resolve({ access_token: "token-C", user: makeUser("C") });
    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBe("token-B"));
    expect(screen.getByTestId("user-id").textContent).toBe("B");
  });

  it("keeps a transient hydration failure distinct from a confirmed invalid token", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    authService.getCurrentUser.mockRejectedValue(new Error("offline"));

    renderApplication();

    await waitFor(() => expect(screen.getByTestId("auth-status").textContent).toBe("validation-error"));
    expect(localStorage.getItem(TOKEN_KEY)).toBe("token-A");
    expect(screen.queryByTestId("private-workspace")).toBeNull();
  });

  it("revalidates a changed cross-tab credential and assigns a fresh session identity", async () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    localStorage.setItem(TOKEN_KEY, "token-A");
    const view = renderApplication();
    await screen.findByText("Private A");
    const previousSession = screen.getByTestId("session-id").textContent;

    localStorage.setItem(TOKEN_KEY, "token-B");
    window.dispatchEvent(new StorageEvent("storage", {
      key: "make-it-happen-auth-signal",
      newValue: JSON.stringify({ sourceId: "other-tab", eventId: "replace-token" }),
    }));

    await waitFor(() => expect(screen.getByTestId("user-id").textContent).toBe("B"));
    expect(screen.getByTestId("session-id").textContent).not.toBe(previousSession);
    expect(view.container.textContent).not.toContain("Private A");
  });

  it("revalidates a BroadcastChannel token replacement without broadcasting credentials", async () => {
    class MockBroadcastChannel {
      static channels = [];

      constructor(name) {
        this.name = name;
        this.listeners = new Set();
        MockBroadcastChannel.channels.push(this);
      }

      addEventListener(type, listener) {
        if (type === "message") this.listeners.add(listener);
      }

      removeEventListener(type, listener) {
        if (type === "message") this.listeners.delete(listener);
      }

      postMessage(data) {
        for (const channel of MockBroadcastChannel.channels) {
          if (channel === this || channel.name !== this.name) continue;
          for (const listener of channel.listeners) listener({ data });
        }
      }

      close() {
        MockBroadcastChannel.channels = MockBroadcastChannel.channels.filter(
          (channel) => channel !== this
        );
      }
    }

    vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApplication();
    await screen.findByText("Private A");
    const previousSession = screen.getByTestId("session-id").textContent;

    localStorage.setItem(TOKEN_KEY, "token-B");
    const otherTab = new MockBroadcastChannel("make-it-happen-auth-session");
    otherTab.postMessage({ sourceId: "other-tab", eventId: "bc-replace-token" });

    await waitFor(() => expect(screen.getByTestId("user-id").textContent).toBe("B"));
    expect(screen.getByTestId("session-id").textContent).not.toBe(previousSession);
    expect(screen.queryByText("Private A")).toBeNull();
    otherTab.close();
  });

  it("clears an observed cross-tab token removal immediately", async () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    localStorage.setItem(TOKEN_KEY, "token-A");
    renderApplication();
    await screen.findByText("Private A");

    localStorage.removeItem(TOKEN_KEY);
    window.dispatchEvent(new StorageEvent("storage", {
      key: "make-it-happen-auth-signal",
      newValue: JSON.stringify({ sourceId: "other-tab", eventId: "remove-token" }),
    }));

    await waitFor(() => expect(screen.getByTestId("auth-status").textContent).toBe("anonymous"));
    expect(screen.queryByTestId("private-workspace")).toBeNull();
  });

  it("clears only known legacy sensitive cache keys and preserves preferences", async () => {
    localStorage.setItem("make-it-happen-captures", "capture-secret");
    localStorage.setItem("make-it-happen-schedules-A", "schedule-secret");
    localStorage.setItem("make-it-happen-ai-chat-A", "chat-secret");
    localStorage.setItem("make-it-happen-schedule", "legacy-schedule");
    localStorage.setItem("mih-tasks", "legacy-tasks");
    localStorage.setItem("theme-preference", "dark");

    renderApplication();
    await waitFor(() => expect(screen.getByTestId("auth-status").textContent).toBe("anonymous"));

    expect(localStorage.getItem("make-it-happen-captures")).toBeNull();
    expect(localStorage.getItem("make-it-happen-schedules-A")).toBeNull();
    expect(localStorage.getItem("make-it-happen-ai-chat-A")).toBeNull();
    expect(localStorage.getItem("make-it-happen-schedule")).toBeNull();
    expect(localStorage.getItem("mih-tasks")).toBeNull();
    expect(localStorage.getItem("theme-preference")).toBe("dark");
  });
});
