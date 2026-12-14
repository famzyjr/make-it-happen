// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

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
  approveScheduleProposal: vi.fn(async () => []),
  updateSchedule: vi.fn(),
  deleteSchedule: vi.fn(),
  deleteAllSchedules: vi.fn(),
}));
const aiService = vi.hoisted(() => ({
  generateScheduleProposal: vi.fn(),
}));

vi.mock("../services/authService", () => authService);
vi.mock("../services/taskService", () => taskService);
vi.mock("../services/scheduleService", () => scheduleService);
vi.mock("../services/aiService", () => aiService);

import { AuthProvider, useAuth } from "../context/AuthContext";
import SessionBoundary from "../context/SessionBoundary";
import CapturePage from "../pages/CapturePage";
import AIOrganiser from "../components/ai-assistant/AIOrganiser";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function Controls() {
  const { login, logout, user } = useAuth();
  return (
    <>
      <output data-testid="owner">{user?.id || "anonymous"}</output>
      <button onClick={() => void login({ email: "a@example.test" }).catch(() => {})}>Login A</button>
      <button onClick={() => void login({ email: "b@example.test" }).catch(() => {})}>Login B</button>
      <button onClick={() => void logout()}>Logout</button>
    </>
  );
}

function Workspace() {
  return (
    <SessionBoundary>
      <CapturePage />
      <AIOrganiser open onClose={() => {}} />
    </SessionBoundary>
  );
}

function TestApplication() {
  return (
    <AuthProvider>
      <Controls />
      <Workspace />
    </AuthProvider>
  );
}

function renderApplication() {
  return render(<StrictMode><TestApplication /></StrictMode>);
}

async function loginAs(account) {
  fireEvent.click(screen.getByRole("button", { name: `Login ${account}` }));
  await waitFor(() => expect(screen.getByTestId("owner").textContent).toBe(account));
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  localStorage.clear();
  vi.clearAllMocks();
  authService.getCurrentUser.mockImplementation(async (token) => ({
    id: token.slice(-1),
    name: `Account ${token.slice(-1)}`,
  }));
  authService.loginUser.mockImplementation(async ({ email }) => {
    const id = email.startsWith("a") ? "A" : "B";
    return { access_token: `token-${id}`, user: { id, name: `Account ${id}` } };
  });
  authService.logoutUser.mockResolvedValue(null);
  taskService.getTasks.mockResolvedValue([]);
  scheduleService.getSchedules.mockResolvedValue([]);
  scheduleService.approveScheduleProposal.mockResolvedValue([]);
});

afterEach(() => cleanup());

describe("session-memory drafts", () => {
  it("never restores legacy Capture or AI conversation/proposal caches", async () => {
    localStorage.setItem("make-it-happen-captures", JSON.stringify([
      { id: "old", title: "Legacy capture secret", createdAt: new Date().toISOString() },
    ]));
    localStorage.setItem("make-it-happen-ai-chat-A", JSON.stringify({
      messages: [{ id: "old-message", role: "user", content: "Legacy chat secret" }],
      proposal: { items: [{ title: "Legacy proposal secret" }] },
      isApproved: false,
    }));

    renderApplication();
    await loginAs("A");

    expect(screen.queryByText("Legacy capture secret")).toBeNull();
    expect(screen.queryByText("Legacy chat secret")).toBeNull();
    expect(screen.queryByText("Legacy proposal secret")).toBeNull();
    expect(localStorage.getItem("make-it-happen-captures")).toBeNull();
    expect(localStorage.getItem("make-it-happen-ai-chat-A")).toBeNull();
  });

  it("discards Capture and AI drafts on logout/account replacement", async () => {
    renderApplication();
    await loginAs("A");

    fireEvent.change(screen.getByLabelText("What do you want to remember?"), {
      target: { value: "A unsaved capture" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Capture item" }));
    expect(screen.getByText("A unsaved capture")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Planning goal"), {
      target: { value: "A private planning prompt" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate proposal" }));
    expect(screen.getByLabelText("Planning goal").value).toBe("A private planning prompt");

    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => expect(screen.getByTestId("owner").textContent).toBe("anonymous"));
    await loginAs("B");

    expect(screen.queryByText("A unsaved capture")).toBeNull();
    expect(screen.getByLabelText("Planning goal").value).toBe("");
    expect(localStorage.getItem("make-it-happen-captures")).toBeNull();
  });

  it("ignores a delayed AI proposal after the account changes even if the mock ignores cancellation", async () => {
    const pendingProposal = deferred();
    aiService.generateScheduleProposal.mockReturnValue(pendingProposal.promise);

    renderApplication();
    await loginAs("A");
    fireEvent.change(screen.getByLabelText("Planning goal"), {
      target: { value: "A plan" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Generate proposal" }));
    await waitFor(() => expect(aiService.generateScheduleProposal).toHaveBeenCalled());
    expect(aiService.generateScheduleProposal.mock.calls[0][0].token).toBe("token-A");

    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => expect(screen.getByTestId("owner").textContent).toBe("anonymous"));
    await loginAs("B");

    await act(async () => {
      pendingProposal.resolve({
        items: [{
          title: "A delayed private proposal",
          date: "2026-12-15",
          start_time: "09:00",
          end_time: "10:00",
        }],
      });
      await pendingProposal.promise;
    });

    await waitFor(() => expect(screen.getByTestId("owner").textContent).toBe("B"));
    expect(screen.queryByText("A delayed private proposal")).toBeNull();
    expect(screen.getByLabelText("Planning goal").value).toBe("");
    expect(localStorage.getItem("make-it-happen-ai-chat-A")).toBeNull();
  });
});
