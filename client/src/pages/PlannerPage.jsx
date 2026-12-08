
import { useState } from "react";

import CalendarView from "../components/planner/CalendarView";
import AIOrganiser from "../components/ai-assistant/AIOrganiser";

export default function PlannerPage() {
  const [currentDate, setCurrentDate] = useState(
    () => new Date()
  );

  const [activeView, setActiveView] = useState("Week");

  // Called after the AI successfully adds an event
  function handleEventAdded(date) {
    setCurrentDate(new Date(`${date}T00:00:00`));
    setActiveView("Day");
  }

  return (
    <div className="min-w-0 space-y-6">

      {/* PLANNER PAGE HEADER */}
      <section>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">
          Your workspace
        </p>

        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Planner
        </h1>

        <p className="mt-1 text-sm text-slate-500">
          Make time for what matters.
        </p>
      </section>

      {/* CALENDAR AND AI ORGANISER */}
      <div className="grid min-w-0 grid-cols-1 items-stretch gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">

        {/* CALENDAR */}
        <CalendarView
          currentDate={currentDate}
          setCurrentDate={setCurrentDate}
          activeView={activeView}
          setActiveView={setActiveView}
        />

        {/* AI ORGANISER */}
        <AIOrganiser
          onEventAdded={handleEventAdded}
        />

      </div>
    </div>
  );
}
