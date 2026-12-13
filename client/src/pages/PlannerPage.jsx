
import { useState } from "react";
import {
  CalendarDays,
  ListTodo,
  Sparkles,
  X,
  LogOut,
} from "lucide-react";

import { useNavigate } from "react-router-dom";

import CalendarView from "../components/planner/CalendarView";
import AIOrganiser from "../components/ai-assistant/AIOrganiser";
import TasksPanel from "../components/workspace/TasksPanel";

import { useAuth } from "../context/AuthContext";

// Right sidebar navigation
const panelOptions = [
  {
    id: "tasks",
    label: "Tasks",
    icon: ListTodo,
  },
  {
    id: "chat",
    label: "AI Chat",
    icon: Sparkles,
  },
];

export default function PlannerPage() {
  // Calendar state
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [activeView, setActiveView] = useState("Week");

  // Right sidebar state
  const [activePanel, setActivePanel] = useState("tasks");

  // Authentication
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // User initials
  const initials = user?.name
    ? user.name.charAt(0).toUpperCase()
    : "U";

  // Handle logout
  function handleLogout() {
    void logout();
    navigate("/login", { replace: true });
  }

  // Update calendar after AI adds an event
  function handleEventAdded(date) {
    setCurrentDate(new Date(`${date}T00:00:00`));
    setActiveView("Day");
  }

  // Open or close a panel
  function togglePanel(panel) {
    setActivePanel((current) =>
      current === panel ? null : panel
    );
  }

  return (
    <section className="relative flex h-full min-h-[560px] min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">

      {/* MAIN CALENDAR */}
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <CalendarView
          currentDate={currentDate}
          setCurrentDate={setCurrentDate}
          activeView={activeView}
          setActiveView={setActiveView}
        />
      </div>

      {/* RIGHT CONTENT PANEL */}
      {activePanel && (
        <aside
          aria-label={
            activePanel === "tasks"
              ? "Tasks panel"
              : "AI chat panel"
          }
          className="absolute inset-y-0 right-[52px] z-30 flex w-[min(360px,calc(100%-104px))] flex-col border-l border-slate-200 bg-white shadow-xl sm:w-[340px] lg:static lg:z-auto lg:w-[340px] lg:shrink-0 lg:shadow-none"
        >

          {/* MOBILE PANEL HEADER */}
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 lg:hidden">
            <span className="text-sm font-semibold text-slate-800">
              {activePanel === "tasks" ? "Tasks" : "AI Chat"}
            </span>

            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Close panel"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-700"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          {/* PANEL CONTENT */}
          <div className="min-h-0 flex-1 overflow-hidden">
            {activePanel === "tasks" ? (
              <TasksPanel />
            ) : (
              <AIOrganiser
                onEventAdded={handleEventAdded}
              />
            )}
          </div>
        </aside>
      )}

      {/* PERMANENT RIGHT ICON RAIL */}
      <nav
        aria-label="Planner tools"
        className="z-40 flex h-full w-[52px] shrink-0 flex-col items-center gap-2 border-l border-slate-200 bg-slate-50 px-1 py-4"
      >

        {/* PLANNER ICON */}
        <div
          className="mb-2 flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"
          title="Planner"
        >
          <CalendarDays size={18} aria-hidden="true" />
        </div>

        {/* TASKS AND AI CHAT */}
        {panelOptions.map((item) => {
          const Icon = item.icon;
          const active = activePanel === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => togglePanel(item.id)}
              aria-label={`${active ? "Close" : "Open"} ${item.label} panel`}
              aria-pressed={active}
              title={item.label}
              className={`flex size-10 items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 motion-reduce:transition-none ${
                active
                  ? "bg-emerald-100 text-emerald-800"
                  : "text-slate-500 hover:bg-white hover:text-emerald-700"
              }`}
            >
              <Icon size={20} aria-hidden="true" />
            </button>
          );
        })}

        {/* PUSH PROFILE AND LOGOUT TO BOTTOM */}
        <div className="mt-auto flex w-full flex-col items-center gap-3 border-t border-slate-200 pt-4">

          {/* USER PROFILE */}
          <div className="group relative">
            <button
              type="button"
              aria-label={`User profile: ${user?.name || "User"}`}
              title={user?.name || "User profile"}
              className="flex size-10 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-800 hover:bg-emerald-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              {initials}
            </button>

            {/* PROFILE DETAILS TOOLTIP */}
            <div className="pointer-events-none absolute right-full top-0 z-50 mr-3 hidden w-48 rounded-xl border border-slate-200 bg-white p-3 opacity-0 shadow-lg group-hover:block group-hover:opacity-100 group-focus-within:block group-focus-within:opacity-100">
              <p className="truncate text-sm font-bold text-slate-900">
                {user?.name || "User"}
              </p>

              <p className="truncate text-xs text-slate-500">
                {user?.email || ""}
              </p>
            </div>
          </div>

          {/* LOGOUT */}
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            aria-label="Sign out"
            className="flex size-10 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 motion-reduce:transition-none"
          >
            <LogOut size={19} aria-hidden="true" />
          </button>

        </div>
      </nav>
    </section>
  );
}
