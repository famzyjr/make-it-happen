
import { useRef, useState } from "react";
import {
  ListTodo,
  Sparkles,
  X,
} from "lucide-react";

import CalendarView from "../components/planner/CalendarView";
import AIOrganiser from "../components/ai-assistant/AIOrganiser";
import TasksPanel from "../components/workspace/TasksPanel";

import { PageContainer, PageHeader } from "../components/ui/Page";
import { Button } from "../components/ui/Primitives";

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
  const [compact] = useState(() => window.matchMedia?.("(width < 80rem)").matches ?? false);
  const panelButtons = useRef({});

  // Calendar state
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [activeView, setActiveView] = useState(compact ? "Day" : "Week");

  // Right sidebar state
  const [activePanel, setActivePanel] = useState(compact ? null : "tasks");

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

  function closePanel() {
    panelButtons.current[activePanel]?.focus();
    setActivePanel(null);
  }

  return (
    <PageContainer width="wide">
      <PageHeader title="Calendar" />
      <section className="relative flex h-[max(36rem,70dvh)] min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">

        {/* MAIN CALENDAR */}
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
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
            className="absolute inset-y-0 right-[52px] z-30 flex w-[calc(100%-52px)] max-w-[360px] flex-col border-l border-slate-200 bg-white shadow-xl sm:w-[340px] xl:static xl:z-auto xl:w-[340px] xl:shrink-0 xl:shadow-none"
          >

            {/* MOBILE PANEL HEADER */}
            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 xl:hidden">
              <span className="text-sm font-semibold text-slate-800">
                {activePanel === "tasks" ? "Tasks" : "AI Chat"}
              </span>

              <Button
                type="button"
                onClick={closePanel}
                aria-label="Close panel"
                variant="ghost"
                className="ui-icon-button"
              >
                <X size={18} aria-hidden="true" />
              </Button>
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

          {/* TASKS AND AI CHAT */}
          {panelOptions.map((item) => {
            const Icon = item.icon;
            const active = activePanel === item.id;

            return (
              <button
                key={item.id}
                ref={(node) => { panelButtons.current[item.id] = node; }}
                type="button"
                onClick={() => togglePanel(item.id)}
                aria-label={`${active ? "Close" : "Open"} ${item.label} panel`}
                aria-pressed={active}
                title={item.label}
                className={`flex size-11 items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 motion-reduce:transition-none ${
                  active
                    ? "bg-emerald-100 text-emerald-800"
                    : "text-slate-500 hover:bg-white hover:text-emerald-700"
                }`}
              >
                <Icon size={20} aria-hidden="true" />
              </button>
            );
          })}

        </nav>
      </section>
    </PageContainer>
  );
}
