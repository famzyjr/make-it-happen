// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const service = vi.hoisted(() => ({
  breakdownCaptureTask: vi.fn(),
  extractCaptureFile: vi.fn(),
  extractCaptureText: vi.fn(),
}));
const tasksApi = vi.hoisted(() => ({
  addTask: vi.fn(),
  refreshTasks: vi.fn(),
  tasks: [],
}));
const authApi = vi.hoisted(() => ({ session: null }));

vi.mock("../services/captureService", () => service);
vi.mock("../context/TaskContext", () => ({ useTasks: () => tasksApi }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => authApi }));
vi.mock("../services/sessionUtils", () => ({ isSessionCurrent: (session) => Boolean(session?.isCurrent()) }));

import CapturePage from "./CapturePage";

function makeSession() {
  let current = true;
  return {
    token: "token-A",
    isCurrent: () => current,
    end: () => { current = false; },
  };
}

function renderCapture() {
  return render(<CapturePage />);
}

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  const session = makeSession();
  authApi.session = session;
  tasksApi.tasks = [];
  tasksApi.refreshTasks.mockResolvedValue([]);
  tasksApi.addTask.mockImplementation(async (task) => ({ id: `task-${task.title}`, ...task }));
  service.extractCaptureText.mockResolvedValue({ drafts: [{ title: "Prepare showcase", description: "Bring the demo phone.", due_date: "2035-04-12", warnings: ["Check the date."] }], warnings: [] });
  service.extractCaptureFile.mockResolvedValue({ drafts: [{ title: "Review scanned notes", warnings: [] }], warnings: [] });
  service.breakdownCaptureTask.mockResolvedValue({ subtasks: [{ title: "Prepare materials", estimated_minutes: 20 }], warnings: [] });
  vi.clearAllMocks();
  // clearAllMocks retains the session fixture and restore mocks below.
  authApi.session = session;
  tasksApi.tasks = [];
  tasksApi.refreshTasks.mockResolvedValue([]);
  tasksApi.addTask.mockImplementation(async (task) => ({ id: `task-${task.title}`, ...task }));
  service.extractCaptureText.mockResolvedValue({ drafts: [{ title: "Prepare showcase", description: "Bring the demo phone.", due_date: "2035-04-12", warnings: ["Check the date."] }], warnings: [] });
  service.extractCaptureFile.mockResolvedValue({ drafts: [{ title: "Review scanned notes", warnings: [] }], warnings: [] });
  service.breakdownCaptureTask.mockResolvedValue({ subtasks: [{ title: "Prepare materials", estimated_minutes: 20 }], warnings: [] });
});

afterEach(() => cleanup());

describe("Capture review workflow", () => {
  it.each([
    ["text", "Text capture is ready", "Paste or type notes", ""],
    ["camera", "Camera capture is selected", "Take a photo", ""],
    ["image", "Image upload is selected", "Choose image", "image/jpeg,image/png"],
    ["pdf", "PDF upload is selected", "Choose PDF", "application/pdf"],
  ])("activates %s capture from its query shortcut without opening a picker", (mode, message, action, accept) => {
    window.history.replaceState({}, "", `/capture?mode=${mode}`);
    const pickerClick = vi.spyOn(HTMLInputElement.prototype, "click");
    renderCapture();

    expect(screen.getByText(new RegExp(message))).toBeTruthy();
    if (mode === "text") {
      expect(document.activeElement).toBe(screen.getByLabelText(action));
    } else {
      expect(document.activeElement).toBe(screen.getByRole("button", { name: action }));
      expect(pickerClick).not.toHaveBeenCalled();
    }
    if (accept) expect(screen.getByLabelText("Choose image or PDF file").accept).toBe(accept);
    pickerClick.mockRestore();
  });

  it("extracts text into editable, unselected drafts and displays warnings", async () => {
    renderCapture();
    fireEvent.change(screen.getByLabelText("Paste or type notes"), { target: { value: "Prepare the showcase by Thursday." } });
    fireEvent.click(screen.getByRole("button", { name: "Extract tasks with AI" }));

    expect(await screen.findByDisplayValue("Prepare showcase")).toBeTruthy();
    expect(screen.getByText("Check the date.")).toBeTruthy();
    expect(screen.getByLabelText("Select Prepare showcase to save").checked).toBe(false);
    expect(service.extractCaptureText).toHaveBeenCalledWith(authApi.session, "Prepare the showcase by Thursday.");
  });

  it("shows AI-generated subtasks and safe resource links, and drops unsafe links", async () => {
    service.extractCaptureText.mockResolvedValueOnce({ drafts: [{
      title: "Improve my CV",
      description: "Tailor it for a graduate role.",
      subtasks: [{ title: "List recent projects", estimated_minutes: 20 }],
      resources: [
        { title: "Resume guide", url: "https://www.indeed.com/career-advice/resumes-cover-letters", reason: "Practical advice." },
        { title: "Duplicate guide", url: "https://www.indeed.com/career-advice/resumes-cover-letters/", reason: "Duplicate." },
        { title: "Unsafe link", url: "javascript:alert(1)", reason: "Unsafe." },
        { title: "Plain HTTP", url: "http://example.com", reason: "Not HTTPS." },
      ],
    }], warnings: [] });
    renderCapture();
    fireEvent.change(screen.getByLabelText("Paste or type notes"), { target: { value: "Improve my CV" } });
    fireEvent.click(screen.getByRole("button", { name: "Extract tasks with AI" }));

    expect(await screen.findByDisplayValue("Improve my CV")).toBeTruthy();
    expect(screen.getByDisplayValue("List recent projects")).toBeTruthy();
    expect(screen.getByLabelText("Select subtask 1 for Improve my CV").checked).toBe(false);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toContain("Resume guide");
    expect(links[0].href).toBe("https://www.indeed.com/career-advice/resumes-cover-letters");
    expect(links[0].target).toBe("_blank");
    expect(links[0].rel).toBe("noopener noreferrer");
    expect(screen.queryByText("Unsafe link")).toBeNull();
    expect(screen.queryByText("Plain HTTP")).toBeNull();
  });

  it("keeps extraction errors recoverable and preserves source content", async () => {
    service.extractCaptureText.mockRejectedValueOnce(new Error("AI service unavailable"));
    renderCapture();
    fireEvent.change(screen.getByLabelText("Paste or type notes"), { target: { value: "Plan the workshop" } });
    fireEvent.click(screen.getByRole("button", { name: "Extract tasks with AI" }));

    expect(await screen.findByText(/AI service unavailable/)).toBeTruthy();
    expect(screen.getByLabelText("Paste or type notes").value).toBe("Plan the workshop");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByDisplayValue("Prepare showcase")).toBeTruthy();
  });

  it("uploads a supported PDF using the file extraction service", async () => {
    renderCapture();
    const file = new File(["text"], "notes.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Choose image or PDF file"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Extract from file" }));

    expect(await screen.findByDisplayValue("Review scanned notes")).toBeTruthy();
    expect(service.extractCaptureFile).toHaveBeenCalledWith(authApi.session, file);
  });

  it("edits drafts, keeps selection explicit, and saves only selected subtasks", async () => {
    renderCapture();
    fireEvent.change(screen.getByLabelText("Paste or type notes"), { target: { value: "Prepare the showcase." } });
    fireEvent.click(screen.getByRole("button", { name: "Extract tasks with AI" }));
    await screen.findByDisplayValue("Prepare showcase");

    fireEvent.change(screen.getByLabelText("Task title"), { target: { value: "Prepare product showcase" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Bring the demo phone and notes." } });
    fireEvent.click(screen.getByRole("button", { name: "Suggest subtasks" }));
    expect(await screen.findByDisplayValue("Prepare materials")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Select subtask 1 for Prepare product showcase"));
    fireEvent.click(screen.getByLabelText("Select Prepare product showcase to save"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm 1 task" }));

    await waitFor(() => expect(tasksApi.addTask).toHaveBeenCalledOnce());
    expect(tasksApi.addTask.mock.calls[0][0]).toMatchObject({
      title: "Prepare product showcase",
      description: "Bring the demo phone and notes.",
      subtasks: [{ title: "Prepare materials", estimatedMinutes: 20 }],
    });
    expect(await screen.findByText("1 task saved to My Tasks.")).toBeTruthy();
    expect(tasksApi.refreshTasks).toHaveBeenCalledTimes(2);
  });

  it("enforces the eight-subtask limit and allows removing unsaved drafts", async () => {
    renderCapture();
    fireEvent.change(screen.getByLabelText("What do you want to remember?"), { target: { value: "Write the report" } });
    fireEvent.click(screen.getByRole("button", { name: "Capture item" }));
    await screen.findByText("Draft 1");
    for (let index = 0; index < 8; index += 1) {
      const addButton = screen.getByRole("button", { name: "Add subtask" });
      if (index < 8) fireEvent.click(addButton);
    }
    expect(screen.getByText("8 / 8 · select each subtask to include it.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add subtask" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Discard Write the report" }));
    expect(screen.queryByText("Draft 1")).toBeNull();
    expect(tasksApi.addTask).not.toHaveBeenCalled();
  }, 15000);

  it("preserves failed drafts after partial confirmation", async () => {
    service.extractCaptureText.mockResolvedValueOnce({ drafts: [
      { title: "Save this draft" },
      { title: "Keep this draft" },
    ], warnings: [] });
    tasksApi.addTask.mockImplementationOnce(async (task) => ({ id: "saved-first", ...task }))
      .mockRejectedValueOnce(Object.assign(new Error("Invalid title"), { status: 422 }));
    renderCapture();
    fireEvent.change(screen.getByLabelText("Paste or type notes"), { target: { value: "Two tasks" } });
    fireEvent.click(screen.getByRole("button", { name: "Extract tasks with AI" }));
    await screen.findByDisplayValue("Save this draft");
    fireEvent.click(screen.getByLabelText("Select Save this draft to save"));
    fireEvent.click(screen.getByLabelText("Select Keep this draft to save"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm 2 tasks" }));

    expect(await screen.findByText(/1 saved\. 1 draft remains/)).toBeTruthy();
    expect(screen.queryByDisplayValue("Save this draft")).toBeNull();
    expect(screen.getByDisplayValue("Keep this draft")).toBeTruthy();
    expect(tasksApi.refreshTasks).toHaveBeenCalled();
  });

  it("reconciles an uncertain save before a retry", async () => {
    const canonicalTask = { id: "saved-after-timeout", title: "Reconcile this task", description: "" };
    tasksApi.addTask.mockRejectedValueOnce(new Error("Connection lost"));
    tasksApi.refreshTasks.mockResolvedValueOnce([])
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([canonicalTask])
      .mockResolvedValueOnce([canonicalTask]);
    renderCapture();
    fireEvent.change(screen.getByLabelText("What do you want to remember?"), { target: { value: "Reconcile this task" } });
    fireEvent.click(screen.getByRole("button", { name: "Capture item" }));
    fireEvent.click(screen.getByLabelText("Select Reconcile this task to save"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm 1 task" }));
    expect(await screen.findByText(/save is unconfirmed/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Confirm 1 task" }));
    expect(await screen.findByText("1 task saved to My Tasks.")).toBeTruthy();
    expect(tasksApi.addTask).toHaveBeenCalledOnce();
    expect(tasksApi.refreshTasks).toHaveBeenCalledTimes(5);
  });

  it("does not apply a delayed extraction after the session ends", async () => {
    let resolveExtraction;
    service.extractCaptureText.mockReturnValueOnce(new Promise((resolve) => { resolveExtraction = resolve; }));
    renderCapture();
    fireEvent.change(screen.getByLabelText("Paste or type notes"), { target: { value: "Private notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Extract tasks with AI" }));
    await waitFor(() => expect(service.extractCaptureText).toHaveBeenCalled());
    authApi.session.end();
    resolveExtraction({ drafts: [{ title: "Delayed private task" }], warnings: [] });
    await waitFor(() => expect(screen.queryByDisplayValue("Delayed private task")).toBeNull());
  });
});
