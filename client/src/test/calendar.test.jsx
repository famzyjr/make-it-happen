// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { dateKey } from "../components/planner/calendarDates";
import { AuthProvider } from "../context/AuthContext";
import { TOKEN_KEY } from "../services/api";

const today = dateKey();
const taskId = "9d040206-88ee-4d81-be41-30650df21289";
const task = { id: taskId, title: "Updated task title", category: "work", status: "pending", subtasks: [] };
const record = (id, title, start, end, extra = {}) => ({
  id, title, date: today, start_time: start, end_time: end, category: "Work", source: "Manual",
  task_id: null, ...extra,
});

let blocks;
let tasks;
let fetchMock;
let desktop;
let intercept;

function openCalendar() {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={["/calendar"]}>
        <AuthProvider><App /></AuthProvider>
      </MemoryRouter>
    </StrictMode>
  );
}

const click = (name, host = screen) => fireEvent.click(host.getByRole("button", { name }));
const change = (label, value, host = screen) => fireEvent.change(host.getByLabelText(label), { target: { value } });
const dialog = () => within(screen.getByRole("dialog"));
const requests = (method, path) => fetchMock.mock.calls.filter(([url, options]) =>
  new URL(url).pathname === path && (options.method ?? "GET") === method
);

async function beginCreate() {
  await screen.findByRole("heading", { name: /this (day|week) is clear/i }, { timeout: 4000 });
  click("Add block");
}

beforeEach(() => {
  blocks = [];
  tasks = [{ ...task }];
  intercept = null;
  localStorage.setItem(TOKEN_KEY, "test-token");
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  desktop = new EventTarget();
  desktop.matches = false;
  vi.stubGlobal("matchMedia", () => desktop);

  fetchMock = vi.fn(async (raw, options) => {
    const path = new URL(raw).pathname;
    const method = options.method ?? "GET";
    const body = options.body && JSON.parse(options.body);
    expect(options.headers.Authorization).toBe("Bearer test-token");
    const override = intercept?.(path, method, body);
    if (override) return override;
    if (path === "/api/auth/me") return Response.json({ id: "A", name: "Account A" });
    if (path === "/api/tasks") return Response.json({ items: tasks });
    if (path === `/api/tasks/${taskId}` && method === "PATCH") {
      Object.assign(tasks[0], body);
      return Response.json(tasks[0]);
    }
    if (path === `/api/tasks/${taskId}` && method === "DELETE") {
      tasks = [];
      blocks = blocks.map((block) => block.task_id === taskId ? { ...block, task_id: null } : block);
      return new Response(null, { status: 204 });
    }
    if (path === "/api/schedules" && method === "GET") return Response.json({ items: blocks });
    if (path === "/api/schedules" && method === "POST") {
      const created = { id: `block-${blocks.length + 1}`, task_id: null, ...body };
      blocks.push(created);
      return Response.json(created, { status: 201 });
    }
    if (path === "/api/schedules/batch" && method === "POST") {
      const created = body.items.map((item, index) => ({ ...item, id: `AI-${index}`, source: "AI", task_id: item.task_id ?? null }));
      blocks.push(...created);
      return Response.json({ items: created }, { status: 201 });
    }
    if (path.startsWith("/api/schedules/")) {
      const existing = blocks.find((block) => block.id === path.split("/").at(-1));
      if (method === "PATCH") {
        Object.assign(existing, body);
        return Response.json(existing);
      }
      if (method === "DELETE") {
        blocks = blocks.filter((block) => block !== existing);
        return new Response(null, { status: 204 });
      }
    }
    throw new Error(`Unexpected fixture request ${method} ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("calendar scheduling", () => {
  it("creates a standalone event, edits the original ID and deletes only that block", async () => {
    openCalendar();
    await beginCreate();
    change("Title", "Coffee with Ada", dialog());
    click("Save block", dialog());
    await screen.findByRole("button", { name: /Edit Coffee with Ada/ });
    expect(blocks[0]).toMatchObject({ task_id: null, start_time: "09:00" });

    click(/Edit Coffee with Ada/);
    change("Saved title", "Coffee with Ada and Sam", dialog());
    change("Start time", "09:30", dialog());
    click("Save block", dialog());
    await screen.findByRole("button", { name: /Edit Coffee with Ada and Sam/ });
    expect(blocks).toHaveLength(1);
    expect(JSON.parse(requests("PATCH", "/api/schedules/block-1")[0][1].body)).toEqual({
      title: "Coffee with Ada and Sam", start_time: "09:30",
    });

    click(/Edit Coffee with Ada and Sam/);
    click("Delete block", dialog());
    click("Delete permanently", dialog());
    await screen.findByText("Calendar block deleted.");
    expect(requests("DELETE", "/api/schedules/block-1")).toHaveLength(1);
    expect(blocks).toEqual([]);
  });

  it("keeps adjacent sessions for one task and updates or unlinks a single ID without touching snapshots", async () => {
    blocks.push(record("first", "Original snapshot", "09:00", "10:00", { task_id: taskId }));
    openCalendar();
    await screen.findByRole("button", { name: /Edit Updated task title/ });
    click("Add block");
    change("Linked task", taskId, dialog());
    change("Start time", "10:00", dialog());
    change("End time", "11:00", dialog());
    click("Save block", dialog());
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Edit Updated task title/ })).toHaveLength(2));
    expect(blocks.every((block) => block.task_id === taskId)).toBe(true);

    click(/Edit Updated task title.*09:00–10:00/);
    change("Start time", "08:30", dialog());
    click("Save block", dialog());
    await screen.findByRole("button", { name: /Edit Updated task title.*08:30–10:00/ });
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ id: "first", title: "Original snapshot", task_id: taskId });

    click(/Edit Updated task title.*08:30–10:00/);
    change("Linked task", "", dialog());
    click("Save block", dialog());
    await screen.findByRole("button", { name: /Edit Original snapshot/ });
    expect(blocks.map((block) => block.task_id)).toEqual([null, taskId]);

    click(/Edit Original snapshot/);
    change("Linked task", taskId, dialog());
    click("Save block", dialog());
    await screen.findByRole("button", { name: /Edit Updated task title.*08:30–10:00/ });
    expect(blocks[0]).toMatchObject({ title: "Original snapshot", task_id: taskId });
  });

  it("keeps blocks across task completion and reopening, then shows standalone snapshots after task deletion", async () => {
    blocks.push(
      record("first", "First snapshot", "09:00", "10:00", { task_id: taskId }),
      record("second", "Second snapshot", "10:00", "11:00", { task_id: taskId })
    );
    openCalendar();
    await screen.findByRole("heading", { name: "Calendar", level: 1 });
    const link = (name) => fireEvent.click(screen.getAllByRole("link", { name })[0]);
    link("My Tasks");
    fireEvent.click(await screen.findByRole("link", { name: task.title }));
    expect(await screen.findByRole("heading", { name: "Scheduled work" })).toBeTruthy();
    expect(screen.getByText("First snapshot")).toBeTruthy();
    expect(screen.getByText("Second snapshot")).toBeTruthy();
    click("Complete task");
    await screen.findByRole("button", { name: "Reopen task" });
    expect(blocks.map((block) => block.task_id)).toEqual([taskId, taskId]);
    click("Reopen task");
    await screen.findByRole("button", { name: "Complete task" });
    link("Open calendar");
    await waitFor(() => expect(screen.getAllByRole("button", { name: /Edit Updated task title/ })).toHaveLength(2));

    link("My Tasks");
    fireEvent.click(await screen.findByRole("link", { name: task.title }));
    click("Delete task");
    click("Delete task", dialog());
    await screen.findByRole("heading", { name: "No tasks yet" });
    link("Calendar");
    await screen.findByRole("button", { name: /Edit First snapshot/ });
    expect(screen.getByRole("button", { name: /Edit Second snapshot/ })).toBeTruthy();
    expect(screen.queryByText("Work session")).toBeNull();
    expect(requests("DELETE", "/api/schedules/first")).toHaveLength(0);
  });

  it("schedules and manages each linked session from task details without changing the deadline", async () => {
    const deadline = "2035-04-30";
    tasks[0].due_date = deadline;
    blocks.push(
      record("late", "Afternoon session", "14:00", "15:00", { task_id: taskId }),
      record("early", "Morning session", "08:00", "09:00", { task_id: taskId }),
      record("standalone", task.title, "12:00", "13:00")
    );
    openCalendar();
    await screen.findByRole("button", { name: /Edit Updated task title.*14:00–15:00/ });
    fireEvent.click(screen.getAllByRole("link", { name: "My Tasks" })[0]);
    fireEvent.click(await screen.findByRole("link", { name: task.title }));
    const scheduled = within(screen.getByRole("region", { name: "Scheduled work" }));
    expect(scheduled.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      expect.stringContaining("Morning session"), expect.stringContaining("Afternoon session"),
    ]);

    click("Schedule session", scheduled);
    expect(dialog().getByLabelText("Linked task").value).toBe(taskId);
    click("Save block", dialog());
    await scheduled.findByText("Work session added.");
    expect(blocks.at(-1)).toMatchObject({ task_id: taskId, date: today, start_time: "09:00" });
    await waitFor(() => expect(requests("GET", "/api/schedules")).toHaveLength(2));

    click(/Edit session Afternoon session/, scheduled);
    change("Saved title", "Moved session", dialog());
    change("Date", "2035-04-12", dialog());
    click("Save block", dialog());
    await scheduled.findByText("Work session updated.");
    expect(JSON.parse(requests("PATCH", "/api/schedules/late")[0][1].body)).toEqual({
      title: "Moved session", date: "2035-04-12",
    });

    click(/Edit session Morning session/, scheduled);
    click("Delete block", dialog());
    click("Delete permanently", dialog());
    await scheduled.findByText("Work session deleted.");
    expect(requests("DELETE", "/api/schedules/early")).toHaveLength(1);
    expect(scheduled.getAllByRole("listitem")).toHaveLength(2);
    expect(blocks.map((block) => block.id)).toEqual(["late", "standalone", "block-4"]);
    expect(screen.getByText(deadline)).toBeTruthy();
    expect(requests("PATCH", `/api/tasks/${taskId}`)).toHaveLength(0);
  });

  it("keeps edits on conflict and allows a corrected adjacent interval", async () => {
    blocks.push(record("busy", "Existing appointment", "09:00", "10:00"));
    intercept = (path, method, body) => path === "/api/schedules" && method === "POST" && body.start_time < "10:00"
      ? Response.json({
        code: "schedule_conflict", conflicts: [{ date: today, start_time: "09:00", end_time: "10:00" }],
      }, { status: 409 })
      : null;
    openCalendar();
    await screen.findByRole("button", { name: /Edit Existing appointment/ });
    click("Add block");
    change("Title", "Focus block", dialog());
    click("Save block", dialog());
    expect((await dialog().findByRole("alert")).textContent).toContain("09:00–10:00");
    expect(dialog().getByLabelText("Title").value).toBe("Focus block");
    expect(blocks).toHaveLength(1);
    change("Start time", "10:00", dialog());
    change("End time", "11:00", dialog());
    click("Save block", dialog());
    await screen.findByRole("button", { name: /Edit Focus block/ });
  });

  it("refreshes a lost create response, finding the saved block without posting twice", async () => {
    intercept = (path, method, body) => {
      if (path !== "/api/schedules" || method !== "POST") return null;
      blocks.push({ ...body, id: "lost-response" });
      return Promise.reject(new Error("Connection dropped"));
    };
    openCalendar();
    await beginCreate();
    change("Title", "Already persisted", dialog());
    const save = dialog().getByRole("button", { name: "Save block" });
    act(() => { save.click(); save.click(); });
    await screen.findByRole("button", { name: /Edit Already persisted/ });
    expect(requests("GET", "/api/schedules")).toHaveLength(2);
    expect(requests("POST", "/api/schedules")).toHaveLength(1);
    expect(blocks).toHaveLength(1);
  });

  it("requires a successful refresh after an uncertain failure before permitting another POST", async () => {
    let failWrite = true;
    let failRead = false;
    intercept = (path, method) => {
      if (path !== "/api/schedules") return null;
      if (method === "POST" && failWrite) {
        failRead = true;
        return Response.json({}, { status: 500 });
      }
      if (method === "GET" && failRead) return Response.json({}, { status: 503 });
      return null;
    };
    openCalendar();
    await beginCreate();
    change("Title", "Keep this draft", dialog());
    click("Save block", dialog());
    await dialog().findByRole("button", { name: "Check calendar" });
    expect(dialog().queryByRole("button", { name: "Save block" })).toBeNull();
    expect(dialog().getByLabelText("Title").value).toBe("Keep this draft");
    failRead = false;
    failWrite = false;
    click("Check calendar", dialog());
    await dialog().findByRole("button", { name: "Save block" });
    expect(requests("POST", "/api/schedules")).toHaveLength(1);
    expect(blocks).toHaveLength(0);
    click("Save block", dialog());
    await screen.findByRole("button", { name: /Edit Keep this draft/ });
  });

  it("keeps reviewed AI selections and edits after a rejected approval and only saves selected blocks", async () => {
    let rejectApproval = true;
    intercept = (path, method) => {
      if (path === "/api/schedules/plan") return Response.json({
        items: [
          { title: task.title, date: today, start_time: "09:00", end_time: "10:00", category: "Work" },
          { title: "Second suggestion", date: today, start_time: "10:00", end_time: "11:00", category: "Personal" },
          { title: "Discarded suggestion", date: today, start_time: "11:00", end_time: "12:00", category: "Personal" },
        ],
        warnings: ["Leave time for travel."],
      });
      if (path === "/api/schedules/batch" && method === "POST" && rejectApproval) {
        return Response.json({ code: "schedule_conflict", conflicts: [] }, { status: 409 });
      }
      return null;
    };
    openCalendar();
    await screen.findByRole("heading", { name: "This day is clear" });
    click("Plan with AI");
    change("Planning goal", "Prepare for the showcase", dialog());
    click("Generate proposal", dialog());
    await dialog().findByText("Leave time for travel.");
    expect(dialog().getByRole("button", { name: "Approve selected blocks" }).disabled).toBe(true);
    click("Discard Discarded suggestion", dialog());
    expect(dialog().queryByText("Discarded suggestion")).toBeNull();
    click(`Edit proposal ${task.title}`, dialog());
    change("End time", "09:45", dialog());
    fireEvent.click(dialog().getByRole("checkbox", { name: `Select ${task.title}` }));
    click("Approve 1 selected", dialog());
    await dialog().findByText(/Some intervals overlap/);
    expect(dialog().getByLabelText("End time").value).toBe("09:45");
    expect(dialog().getByRole("checkbox", { name: `Select ${task.title}` }).checked).toBe(true);
    expect(blocks).toHaveLength(0);

    rejectApproval = false;
    click("Approve 1 selected", dialog());
    await screen.findByText("1 block added to your calendar.");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ title: task.title, end_time: "09:45", task_id: null, source: "AI" });
    click("Plan with AI");
    expect(dialog().getByText("Second suggestion")).toBeTruthy();
  });

  it("offers day navigation, a responsive week and month-to-agenda navigation", async () => {
    blocks.push(record("visible", "A morning block", "06:00", "06:15"));
    openCalendar();
    await screen.findByRole("button", { name: /Edit A morning block/ });
    expect(screen.getByRole("button", { name: "Day", exact: true }).getAttribute("aria-pressed")).toBe("true");
    click("Next day");
    expect(screen.queryByRole("button", { name: /Edit A morning block/ })).toBeNull();
    click("Today");
    expect(screen.getByRole("button", { name: /Edit A morning block/ })).toBeTruthy();
    act(() => { desktop.matches = true; desktop.dispatchEvent(new Event("change")); });
    expect(screen.getByRole("button", { name: "Week", exact: true }).getAttribute("aria-pressed")).toBe("true");
    click("Month");
    click(/, 1 block$/);
    expect(screen.getByRole("button", { name: /Edit A morning block/ })).toBeTruthy();
  });
});
