
import { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Sparkles,
  CalendarDays,
  Clock3,
  Send,
} from "lucide-react";

import { useSchedule } from "../context/ScheduleContext";

const views = ["Day", "Week", "Month"];

function getDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatDate(date, options) {
  return new Intl.DateTimeFormat("en", options).format(date);
}

function getWeekDates(date) {
  const start = new Date(date);
  const day = start.getDay();

  start.setDate(start.getDate() - day);
  start.setHours(0, 0, 0, 0);

  return Array.from({ length: 7 }, (_, index) => {
    const current = new Date(start);
    current.setDate(start.getDate() + index);

    return current;
  });
}

function getBlockPosition(block) {
  const [hours, minutes] = (block.startTime || "09:00")
    .split(":")
    .map(Number);

  const [endHours, endMinutes] = (block.endTime || "10:00")
    .split(":")
    .map(Number);

  const start = hours * 60 + minutes;
  const end = endHours * 60 + endMinutes;

  return {
    top: `${Math.max(0, (start - 480) / 60) * 64}px`,
    height: `${Math.max(36, ((end - start) / 60) * 64)}px`,
  };
}

export default function PlannerPage() {
  const { scheduleBlocks } = useSchedule();

  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [activeView, setActiveView] = useState("Week");
  const [assistantMessage, setAssistantMessage] = useState("");

  const weekDates = useMemo(
    () => getWeekDates(currentDate),
    [currentDate]
  );

  const visibleDates =
    activeView === "Day"
      ? [currentDate]
      : activeView === "Month"
        ? getWeekDates(
            new Date(
              currentDate.getFullYear(),
              currentDate.getMonth(),
              1
            )
          )
        : weekDates;

  function navigateDate(direction) {
    const next = new Date(currentDate);

    if (activeView === "Day") {
      next.setDate(next.getDate() + direction);
    } else if (activeView === "Month") {
      next.setMonth(next.getMonth() + direction);
    } else {
      next.setDate(next.getDate() + direction * 7);
    }

    setCurrentDate(next);
  }

  function getBlocksForDate(date) {
    const key = getDateKey(date);

    return scheduleBlocks.filter(
      (block) => block.date === key
    );
  }

  function handleAssistantSubmit(event) {
    event.preventDefault();

    if (!assistantMessage.trim()) return;

    // The mock scheduling service will handle this request
    // when we implement AI schedule generation.
    setAssistantMessage("");
  }

  const dateLabel =
    activeView === "Month"
      ? formatDate(currentDate, {
          month: "long",
          year: "numeric",
        })
      : activeView === "Day"
        ? formatDate(currentDate, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })
        : `${formatDate(weekDates[0], {
            day: "numeric",
            month: "short",
          })} – ${formatDate(weekDates[6], {
            day: "numeric",
            month: "short",
            year: "numeric",
          })}`;

  return (
    <div className="min-w-0 space-y-6">
      {/* PLANNER HEADER */}
      <section className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">
            Your workspace
          </p>

          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Planner
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Make time for what matters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* TODAY */}
          <button
            type="button"
            onClick={() => setCurrentDate(new Date())}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 motion-reduce:transition-none"
          >
            Today
          </button>

          {/* DATE NAVIGATION */}
          <div className="flex items-center rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => navigateDate(-1)}
              aria-label="Previous date range"
              className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-700"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>

            <span className="min-w-36 px-2 text-center text-xs font-semibold text-slate-800 sm:text-sm">
              {dateLabel}
            </span>

            <button
              type="button"
              onClick={() => navigateDate(1)}
              aria-label="Next date range"
              className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-700"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>

          {/* CALENDAR VIEWS */}
          <div className="flex rounded-xl border border-slate-200 bg-white p-1">
            {views.map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                aria-pressed={activeView === view}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 motion-reduce:transition-none ${
                  activeView === view
                    ? "bg-emerald-700 text-white shadow-sm"
                    : "text-slate-600 hover:bg-emerald-50 hover:text-emerald-800"
                }`}
              >
                {view}
              </button>
            ))}
          </div>

          {/* NEW TASK */}
          <button
            type="button"
            onClick={() => {
              setActiveView("Day");
              setCurrentDate(new Date());
            }}
            className="flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 motion-reduce:transition-none"
          >
            <Plus size={17} aria-hidden="true" />
            New task
          </button>
        </div>
      </section>

      {/* CALENDAR + AI ORGANISER */}
      <div className="grid min-w-0 grid-cols-1 items-stretch gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">

        {/* CALENDAR */}
        <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {/* CALENDAR TITLE */}
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4 sm:px-5">
            <div>
              <h2 className="font-semibold text-slate-900">
                Your schedule
              </h2>

              <p className="mt-1 text-xs text-slate-500">
                Scheduled activities and commitments
              </p>
            </div>

            <div className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <CalendarDays size={19} aria-hidden="true" />
            </div>
          </div>

          {/* CALENDAR GRID */}
          <div className="overflow-x-auto">
            <div
              className="min-w-[680px]"
              style={{
                display: "grid",
                gridTemplateColumns: `64px repeat(${visibleDates.length}, minmax(0, 1fr))`,
              }}
            >
              {/* EMPTY CORNER */}
              <div className="border-b border-slate-100 bg-slate-50/70 p-3" />

              {/* DATE HEADINGS */}
              {visibleDates.map((date) => {
                const isToday =
                  getDateKey(date) === getDateKey(new Date());

                return (
                  <div
                    key={getDateKey(date)}
                    className={`border-b border-l border-slate-100 px-2 py-3 text-center ${
                      isToday ? "bg-emerald-50/60" : "bg-white"
                    }`}
                  >
                    <p className="text-xs font-medium text-slate-500">
                      {formatDate(date, {
                        weekday: "short",
                      })}
                    </p>

                    <p
                      className={`mx-auto mt-1 flex size-8 items-center justify-center rounded-full text-sm font-semibold ${
                        isToday
                          ? "bg-emerald-700 text-white"
                          : "text-slate-800"
                      }`}
                    >
                      {date.getDate()}
                    </p>
                  </div>
                );
              })}

              {/* TIME LABELS */}
              <div className="relative">
                {Array.from({ length: 12 }, (_, index) => (
                  <div
                    key={index}
                    className="h-16 border-b border-slate-100 bg-slate-50/40 pr-2 pt-1 text-right text-[11px] text-slate-400"
                  >
                    {`${String(index + 8).padStart(2, "0")}:00`}
                  </div>
                ))}
              </div>

              {/* DATE COLUMNS */}
              {visibleDates.map((date) => (
                <div
                  key={getDateKey(date)}
                  className="relative border-l border-slate-100"
                >
                  {/* HOURLY GRID LINES */}
                  {Array.from({ length: 12 }, (_, index) => (
                    <div
                      key={index}
                      className="h-16 border-b border-slate-100"
                    />
                  ))}

                  {/* SCHEDULE BLOCKS */}
                  {getBlocksForDate(date).map((block) => {
                    const position = getBlockPosition(block);

                    return (
                      <article
                        key={block.id}
                        className="absolute left-1 right-1 overflow-hidden rounded-lg border border-emerald-200 bg-emerald-50 p-2 shadow-sm"
                        style={position}
                      >
                        <p className="truncate text-xs font-semibold text-emerald-950">
                          {block.title}
                        </p>

                        <p className="mt-1 text-[10px] font-medium text-emerald-700">
                          {block.startTime} – {block.endTime}
                        </p>
                      </article>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* EMPTY STATE */}
          {scheduleBlocks.length === 0 && (
            <div className="border-t border-slate-100 bg-emerald-50/30 px-5 py-4">
              <p className="text-sm text-slate-600">
                Your calendar is empty. Ask your AI Organiser to help
                plan your first schedule.
              </p>
            </div>
          )}
        </section>

        {/* AI ORGANISER PANEL */}
        <aside className="flex min-h-[560px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

          {/* AI HEADER */}
          <div className="flex items-center gap-3 border-b border-slate-100 bg-emerald-50/50 p-5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
              <Sparkles size={21} aria-hidden="true" />
            </div>

            <div className="min-w-0">
              <h2 className="font-semibold text-slate-900">
                AI Organiser
              </h2>

              <p className="text-xs text-slate-500">
                Your personal planning assistant
              </p>
            </div>

            <span className="ml-auto size-2 shrink-0 rounded-full bg-emerald-500" aria-label="Prototype available" />
          </div>

          {/* AI CONVERSATION AREA */}
          <div className="flex flex-1 flex-col justify-center p-5">

            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
              <Clock3 size={25} aria-hidden="true" />
            </div>

            <h3 className="mt-4 text-center font-semibold text-slate-900">
              Let's organise your time
            </h3>

            <p className="mt-2 text-center text-sm leading-6 text-slate-500">
              Tell me what you need to accomplish. I'll help turn
              your goals into a realistic schedule.
            </p>

            {/* SUGGESTIONS */}
            <div className="mt-6 space-y-2">
              {[
                "Help me plan my study week",
                "Organise my project deadline",
                "Find time for my priorities",
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setAssistantMessage(suggestion)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-left text-xs font-medium text-slate-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 motion-reduce:transition-none"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>

          {/* AI MESSAGE INPUT */}
          <form
            onSubmit={handleAssistantSubmit}
            className="border-t border-slate-100 bg-slate-50/50 p-4"
          >
            <label
              htmlFor="planner-assistant"
              className="sr-only"
            >
              Tell the AI Organiser what you need to plan
            </label>

            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 transition-colors focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100">
              <input
                id="planner-assistant"
                type="text"
                value={assistantMessage}
                onChange={(event) =>
                  setAssistantMessage(event.target.value)
                }
                placeholder="What would you like to plan?"
                className="min-w-0 flex-1 bg-transparent px-2 text-sm text-slate-800 outline-none placeholder:text-slate-400"
              />

              <button
                type="submit"
                aria-label="Send planning request"
                disabled={!assistantMessage.trim()}
                className="rounded-lg bg-emerald-700 p-2.5 text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
              >
                <Send size={17} aria-hidden="true" />
              </button>
            </div>

            <p className="mt-2 text-center text-[10px] text-slate-400">
              AI scheduling prototype · Real AI integration comes later
            </p>
          </form>
        </aside>
      </div>
    </div>
  );
}
