
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
} from "lucide-react";

import { useSchedule } from "../../context/ScheduleContext";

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
  start.setDate(start.getDate() - start.getDay());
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

export default function CalendarView({
  currentDate,
  setCurrentDate,
  activeView,
  setActiveView,
}) {
  const { scheduleBlocks } = useSchedule();

  const weekDates = getWeekDates(currentDate);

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
    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

      {/* CALENDAR HEADER */}
      <div className="flex flex-col gap-4 border-b border-slate-100 px-4 py-4 sm:px-5">

        <div className="flex items-center justify-between">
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

        {/* CALENDAR CONTROLS */}
        <div className="flex flex-wrap items-center justify-between gap-3">

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentDate(new Date())}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              Today
            </button>

            <div className="flex items-center rounded-lg border border-slate-200 p-1">
              <button
                type="button"
                onClick={() => navigateDate(-1)}
                aria-label="Previous date range"
                className="rounded-md p-1.5 text-slate-600 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-700"
              >
                <ChevronLeft size={17} aria-hidden="true" />
              </button>

              <span className="min-w-32 px-2 text-center text-xs font-semibold text-slate-800">
                {dateLabel}
              </span>

              <button
                type="button"
                onClick={() => navigateDate(1)}
                aria-label="Next date range"
                className="rounded-md p-1.5 text-slate-600 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-emerald-700"
              >
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex rounded-lg border border-slate-200 p-1">
            {views.map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                aria-pressed={activeView === view}
                className={`rounded-md px-3 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                  activeView === view
                    ? "bg-emerald-700 text-white"
                    : "text-slate-600 hover:bg-emerald-50"
                }`}
              >
                {view}
              </button>
            ))}
          </div>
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
                  {formatDate(date, { weekday: "short" })}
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
          <div>
            {Array.from({ length: 12 }, (_, index) => (
              <div
                key={index}
                className="h-16 border-b border-slate-100 bg-slate-50/40 pr-2 pt-1 text-right text-[11px] text-slate-400"
              >
                {`${String(index + 8).padStart(2, "0")}:00`}
              </div>
            ))}
          </div>

          {/* SCHEDULE COLUMNS */}
          {visibleDates.map((date) => (
            <div
              key={getDateKey(date)}
              className="relative border-l border-slate-100"
            >
              {Array.from({ length: 12 }, (_, index) => (
                <div
                  key={index}
                  className="h-16 border-b border-slate-100"
                />
              ))}

              {getBlocksForDate(date).map((block) => (
                <article
                  key={block.id}
                  className="absolute left-1 right-1 overflow-hidden rounded-lg border border-emerald-200 bg-emerald-50 p-2 shadow-sm"
                  style={getBlockPosition(block)}
                >
                  <p className="truncate text-xs font-semibold text-emerald-950">
                    {block.title}
                  </p>

                  <p className="mt-1 text-[10px] font-medium text-emerald-700">
                    {block.startTime} – {block.endTime}
                  </p>
                </article>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* EMPTY STATE */}
      {scheduleBlocks.length === 0 && (
        <div className="border-t border-slate-100 bg-emerald-50/30 px-5 py-4">
          <p className="text-sm text-slate-600">
            Your calendar is empty. Use your AI Organiser to plan your first activity.
          </p>
        </div>
      )}
    </section>
  );
}
