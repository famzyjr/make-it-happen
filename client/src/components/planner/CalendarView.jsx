import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useSchedule } from "../../context/ScheduleContext";
import { useTasks } from "../../context/TaskContext";
import { EmptyState, ErrorState, Feedback, LoadingState } from "../ui/Feedback";
import { Button, Card } from "../ui/Primitives";
import { addDays, byStart, dateKey, formatDate, humanDate, interval, weekStarting } from "./calendarDates";

const weekOffsets = [0, 1, 2, 3, 4, 5, 6];
const dayLabel = { weekday: "short" };
const monthDay = { month: "short", day: "numeric" };

function EventButton({ block, taskTitle, onEdit }) {
  const title = taskTitle || block.title;
  const linked = Boolean(block.taskId);
  const kind = linked ? "Work session" : "Event";
  return (
    <li className="min-w-0">
      <button type="button" onClick={() => onEdit(block)}
        aria-label={`Edit ${title}, ${humanDate(block.date)}, ${interval(block)}`}
        className={`flex min-h-11 w-full min-w-0 flex-col gap-1 rounded-xl border border-s-4 p-2.5 text-start text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none ${linked
          ? "border-line border-s-primary bg-soft-green hover:bg-green-100"
          : "border-line border-s-info bg-blue-50 hover:bg-blue-100"}`}>
        <span className={`text-xs font-semibold ${linked ? "text-primary" : "text-blue-800"}`}>{kind}</span>
        <span className="text-sm font-semibold wrap-anywhere">{title}</span>
        <span className="text-xs tabular-nums wrap-anywhere">{interval(block)}</span>
        <span className="text-xs wrap-anywhere">{block.category}</span>
      </button>
    </li>
  );
}

export default function CalendarView({ currentDate, setCurrentDate, view, setView, onEdit, onAdd }) {
  const { scheduleBlocks, isLoadingSchedules, scheduleError, refreshSchedules } = useSchedule();
  const { tasks, taskError, refreshTasks } = useTasks();
  const today = dateKey();
  const selected = dateKey(currentDate);
  const weekStart = weekStarting(currentDate);
  const week = weekOffsets.map((offset) => addDays(weekStart, offset));
  const firstOfMonth = new Date(currentDate);
  firstOfMonth.setDate(1);
  const monthStart = weekStarting(firstOfMonth);
  const month = Array.from({ length: 42 }, (_, index) => addDays(monthStart, index));
  const taskTitles = new Map(tasks.map((task) => [task.id, task.title]));
  const byDate = new Map();
  for (const block of [...scheduleBlocks].sort(byStart)) {
    if (!byDate.has(block.date)) byDate.set(block.date, []);
    byDate.get(block.date).push(block);
  }

  const periodLabel = view === "Month"
    ? formatDate(currentDate, { month: "long", year: "numeric" })
    : view === "Week"
      ? `${formatDate(week[0], monthDay)} – ${formatDate(week[6], { ...monthDay, year: "numeric" })}`
      : humanDate(selected);
  const period = { Day: "day", Week: "week", Month: "month" }[view];
  const dailyBlocks = byDate.get(selected) ?? [];
  const weekIsEmpty = week.every((day) => !byDate.has(dateKey(day)));

  function navigate(direction) {
    if (view === "Month") {
      const next = new Date(firstOfMonth);
      next.setMonth(next.getMonth() + direction);
      setCurrentDate(next);
    } else {
      setCurrentDate(addDays(currentDate, direction * (view === "Week" ? 7 : 1)));
    }
  }

  function eventList(blocks) {
    return <ul className="grid min-w-0 content-start gap-2">
      {blocks.map((block) => <EventButton key={block.id} block={block} taskTitle={taskTitles.get(block.taskId)} onEdit={onEdit} />)}
    </ul>;
  }

  function dayButton(day, monthCell = false) {
    const key = dateKey(day);
    const active = selected === key;
    const count = byDate.get(key)?.length ?? 0;
    return (
      <button key={key} type="button"
        aria-label={monthCell ? `${humanDate(key)}, ${count} ${count === 1 ? "block" : "blocks"}` : humanDate(key)}
        aria-current={today === key ? "date" : undefined} aria-pressed={active}
        onClick={() => {
          setCurrentDate(day);
          if (monthCell) setView("Day");
        }}
        className={`flex min-h-11 min-w-0 flex-col items-center justify-center rounded-xl px-0.5 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none ${active
          ? "bg-primary text-white"
          : today === key ? "bg-soft-green text-primary" : "text-ink hover:bg-page"}`}>
        <span className={monthCell ? "min-[370px]:hidden" : ""}>{formatDate(day, dayLabel)}</span>
        <strong className="text-sm tabular-nums">{day.getDate()}</strong>
        {monthCell && count > 0 && <span className="tabular-nums">{count}</span>}
      </button>
    );
  }

  const initialLoad = isLoadingSchedules && !scheduleBlocks.length;
  const failedRead = scheduleError && !scheduleBlocks.length;

  return (
    <section aria-label="Calendar schedule" className="space-y-4">
      <Card className="p-3 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-ink sm:text-xl" aria-live="polite">{periodLabel}</h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Date navigation">
            <Button variant="secondary" className="ui-icon-button" aria-label={`Previous ${period}`} onClick={() => navigate(-1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </Button>
            <Button variant="secondary" onClick={() => setCurrentDate(new Date())}>Today</Button>
            <Button variant="secondary" className="ui-icon-button" aria-label={`Next ${period}`} onClick={() => navigate(1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1 border-t border-line pt-3" role="group" aria-label="Calendar view">
          {["Day", "Week", "Month"].map((option) => (
            <Button key={option} variant={option === view ? "secondary" : "ghost"}
              aria-pressed={option === view} onClick={() => setView(option)}>{option}</Button>
          ))}
        </div>
        {view === "Day" && (
          <div className="mt-3 grid grid-cols-4 min-[370px]:grid-cols-7 sm:gap-2" role="group" aria-label="Days of this week">
            {week.map((day) => dayButton(day))}
          </div>
        )}
      </Card>

      {taskError && <Feedback tone="warning">
        <span>Current task titles are unavailable. Saved titles are shown.</span>
        <Button variant="ghost" onClick={() => void refreshTasks()}>Retry tasks</Button>
      </Feedback>}
      {scheduleError && !failedRead && <Feedback tone="warning">
        <span>Could not refresh the calendar. The last loaded schedule is shown.</span>
        <Button variant="ghost" onClick={() => void refreshSchedules()}>Retry calendar</Button>
      </Feedback>}
      {initialLoad ? <Card><LoadingState>Loading calendar…</LoadingState></Card>
        : failedRead ? <ErrorState onRetry={() => void refreshSchedules()}>Could not load your calendar.</ErrorState>
        : view === "Month" ? (
          <Card className="grid grid-cols-4 gap-0.5 p-2 min-[370px]:grid-cols-7 sm:gap-2 sm:p-4">
            {week.map((day) => <span key={dateKey(day)} className="hidden pb-1 text-center text-xs font-semibold text-muted min-[370px]:block">{formatDate(day, dayLabel)}</span>)}
            {month.map((day) => <div key={dateKey(day)} className={`grid min-w-0 ${day.getMonth() !== currentDate.getMonth() ? "bg-page" : ""}`}>
              {dayButton(day, true)}
            </div>)}
          </Card>
        ) : view === "Week" ? (
          weekIsEmpty ? <EmptyState icon={CalendarDays} title="This week is clear" description="Add an event or make time for a task."
            action={<Button variant="secondary" onClick={() => onAdd(selected)}>Add a block</Button>} />
            : (
              <div className="grid min-w-0 gap-2 min-[1152px]:grid-cols-7" aria-label="Weekly agenda">
                {week.map((day) => {
                  const key = dateKey(day);
                  const blocks = byDate.get(key) ?? [];
                  return (
                    <Card as="section" key={key} aria-label={humanDate(key)}
                      className={`min-w-0 p-2.5 min-[1152px]:min-h-72 ${key === today ? "border-primary" : ""}`}>
                      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 border-b border-line pb-2">
                        <h3 className="text-sm font-bold text-ink">
                          {formatDate(day, { ...dayLabel, ...monthDay })}
                        </h3>
                        {key === today && <span className="text-xs font-semibold text-primary">Today</span>}
                      </div>
                      {blocks.length ? eventList(blocks) : <p className="py-1 text-xs text-muted">No blocks</p>}
                    </Card>
                  );
                })}
              </div>
            )
        ) : dailyBlocks.length ? (
          <Card as="section" aria-label="Daily agenda" className="p-3 sm:p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">Agenda</h3>
            {eventList(dailyBlocks)}
          </Card>
        ) : (
          <EmptyState icon={CalendarDays} title="This day is clear" description="Add an event or make time for a task."
            action={<Button variant="secondary" onClick={() => onAdd(selected)}>Add a block</Button>} />
        )}
    </section>
  );
}
