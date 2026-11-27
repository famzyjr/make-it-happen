
import { useEffect, useMemo, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  Home,
  ListTodo,
  CalendarDays,
  StickyNote,
  FolderOpen,
  Settings,
  Search,
  Plus,
  Sun,
  Moon,
  Bell,
  Menu,
  X,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CheckCircle2,
  Circle,
  MoreHorizontal,
  Target,
  Play,
  Pause,
  RotateCcw,
  Download,
  Inbox,
  BriefcaseBusiness,
  BookOpen,
  Heart,
  Plane,
  Send,
} from "lucide-react";

const initialTasks = [
  {
    id: 1,
    title: "Complete project proposal",
    category: "Work",
    color: "#8BCB80",
    time: "08:20 AM",
    completed: false,
  },
  {
    id: 2,
    title: "Study for BCH 205",
    category: "Study",
    color: "#83A7F1",
    time: "10:20 AM",
    completed: false,
  },
  {
    id: 3,
    title: "Take a short exercise break",
    category: "Health",
    color: "#F29378",
    time: "02:30 PM",
    completed: false,
  },
  {
    id: 4,
    title: "Review weekly progress",
    category: "Inbox",
    color: "#83A7F1",
    time: "04:30 PM",
    completed: true,
  },
];

const categories = [
  { name: "Inbox", icon: Inbox, color: "#83A7F1" },
  { name: "Work", icon: BriefcaseBusiness, color: "#8BCB80" },
  { name: "Study", icon: BookOpen, color: "#D4E96B" },
  { name: "Health", icon: Heart, color: "#F29378" },
  { name: "Holiday trip", icon: Plane, color: "#E7A5D4" },
];

const mainNavigation = [
  { name: "Dashboard", icon: Home, path: "/dashboard" },
  { name: "My Tasks", icon: ListTodo, path: "/dashboard/tasks" },
  { name: "Calendar", icon: CalendarDays, path: "/dashboard/calendar" },
  { name: "Notes", icon: StickyNote, path: "/dashboard/notes" },
  { name: "Resources", icon: FolderOpen, path: "/dashboard/resources" },
];

function Sidebar({ mobileOpen, closeMenu }) {
  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={closeMenu}
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[250px] flex-col border-r border-gray-100 bg-white transition-transform duration-300 dark:border-white/10 dark:bg-[#17221D] lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-[86px] items-center justify-between px-6">
          <Link to="/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#176B50] text-white">
              <Sparkles size={21} />
            </span>
            <span className="text-xl font-bold tracking-tight text-gray-900 dark:text-white">
              Make It <span className="text-[#22966D]">Happen</span>
            </span>
          </Link>

          <button
            type="button"
            onClick={closeMenu}
            aria-label="Close menu"
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10 lg:hidden"
          >
            <X size={19} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-5">
          <div className="rounded-2xl bg-[#F8FAF8] p-2 dark:bg-white/[0.04]">
            <nav className="space-y-1">
              {mainNavigation.map((item) => {
                const Icon = item.icon;

                return (
                  <NavLink
                    key={item.name}
                    to={item.path}
                    end={item.path === "/dashboard"}
                    onClick={closeMenu}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition ${
                        isActive
                          ? "bg-white text-[#16866B] shadow-sm dark:bg-white/10 dark:text-[#70D9AE]"
                          : "text-gray-600 hover:bg-white/80 dark:text-gray-400 dark:hover:bg-white/5"
                      }`
                    }
                  >
                    <Icon size={19} />
                    {item.name}
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="mb-3 mt-7 flex items-center justify-between px-2">
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              My lists
            </p>
            <button
              type="button"
              aria-label="Add a list"
              className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-[#22966D] dark:hover:bg-white/10"
            >
              <Plus size={18} />
            </button>
          </div>

          <div className="rounded-2xl bg-[#F8FAF8] p-2 dark:bg-white/[0.04]">
            {categories.map((category) => {
              const Icon = category.icon;

              return (
                <button
                  key={category.name}
                  type="button"
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-gray-600 transition hover:bg-white dark:text-gray-400 dark:hover:bg-white/5"
                >
                  <Icon size={18} />
                  <span className="flex-1">{category.name}</span>
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: category.color }}
                  />
                </button>
              );
            })}
          </div>

          <div className="mb-3 mt-7 flex items-center justify-between px-2">
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              Workspace
            </p>
            <button
              type="button"
              aria-label="Add workspace"
              className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-[#22966D] dark:hover:bg-white/10"
            >
              <Plus size={18} />
            </button>
          </div>

          <div className="rounded-2xl bg-[#F8FAF8] p-2 dark:bg-white/[0.04]">
            <div className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-gray-600 dark:text-gray-400">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-lime-200 text-lime-800">
                <Sparkles size={17} />
              </span>
              UI Design
            </div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-gray-600 dark:text-gray-400">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                <BookOpen size={17} />
              </span>
              Learning
            </div>
          </div>
        </div>

        <div className="border-t border-gray-100 p-4 dark:border-white/10">
          <NavLink
            to="/dashboard/settings"
            onClick={closeMenu}
            className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-white/5"
          >
            <Settings size={19} />
            Settings
          </NavLink>

          <div className="mt-2 flex items-center gap-3 rounded-xl bg-[#F8FAF8] p-3 dark:bg-white/[0.04]">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#DDF2E6] font-bold text-[#176B50]">
              D
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-gray-800 dark:text-white">
                Demo User
              </p>
              <p className="text-xs text-gray-400">My workspace</p>
            </div>
            <MoreHorizontal size={19} className="text-gray-400" />
          </div>
        </div>
      </aside>
    </>
  );
}

function MiniCalendar({ selectedDate, setSelectedDate }) {
  const [visibleMonth, setVisibleMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );

  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();

  const days = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const mondayOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const previousMonthDays = new Date(year, month, 0).getDate();

    return Array.from({ length: 42 }, (_, index) => {
      const dayNumber = index - mondayOffset + 1;

      if (dayNumber < 1) {
        return {
          day: previousMonthDays + dayNumber,
          date: new Date(year, month - 1, previousMonthDays + dayNumber),
          outside: true,
        };
      }

      if (dayNumber > daysInMonth) {
        return {
          day: dayNumber - daysInMonth,
          date: new Date(year, month + 1, dayNumber - daysInMonth),
          outside: true,
        };
      }

      return {
        day: dayNumber,
        date: new Date(year, month, dayNumber),
        outside: false,
      };
    });
  }, [year, month]);

  const sameDay = (a, b) =>
    a.getDate() === b.getDate() &&
    a.getMonth() === b.getMonth() &&
    a.getFullYear() === b.getFullYear();

  const today = new Date();

  return (
    <section className="rounded-[22px] bg-white p-5 dark:bg-[#17221D]">
      <div className="mb-5 flex items-center justify-between">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => setVisibleMonth(new Date(year, month - 1, 1))}
          className="rounded-lg border border-gray-100 p-2 text-gray-600 hover:bg-gray-50 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/5"
        >
          <ChevronLeft size={17} />
        </button>

        <div className="text-center">
          <h3 className="text-base font-semibold text-gray-800 dark:text-white">
            {visibleMonth.toLocaleDateString("en", { month: "long" })}
          </h3>
          <p className="text-xs text-gray-400">{year}</p>
        </div>

        <button
          type="button"
          aria-label="Next month"
          onClick={() => setVisibleMonth(new Date(year, month + 1, 1))}
          className="rounded-lg border border-gray-100 p-2 text-gray-600 hover:bg-gray-50 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/5"
        >
          <ChevronRight size={17} />
        </button>
      </div>

      <div className="mb-2 grid grid-cols-7 text-center text-[11px] font-medium text-gray-400">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
          <span key={day} className="py-2">{day}</span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-1">
        {days.map((item, index) => {
          const isSelected = sameDay(item.date, selectedDate);
          const isToday = sameDay(item.date, today);

          return (
            <button
              key={`${item.date.toISOString()}-${index}`}
              type="button"
              onClick={() => setSelectedDate(item.date)}
              className={`relative mx-auto flex h-9 w-9 items-center justify-center rounded-xl text-xs transition ${
                isSelected
                  ? "bg-[#168C75] font-semibold text-white"
                  : item.outside
                    ? "text-gray-300 dark:text-gray-600"
                    : "text-gray-700 hover:bg-[#EAF5EF] dark:text-gray-300 dark:hover:bg-white/10"
              } ${isToday && !isSelected ? "ring-1 ring-[#22966D]" : ""}`}
            >
              {item.day}
              {isToday && !isSelected && (
                <span className="absolute bottom-1 h-1 w-1 rounded-full bg-[#22966D]" />
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function FocusTimer() {
  const [minutes, setMinutes] = useState(30);
  const [secondsLeft, setSecondsLeft] = useState(30 * 60);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;

    const interval = setInterval(() => {
      setSecondsLeft((current) => {
        if (current <= 1) {
          setRunning(false);
          return 0;
        }
        return current - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [running]);

  const changeDuration = (amount) => {
    const next = Math.min(120, Math.max(5, minutes + amount));
    setMinutes(next);
    setSecondsLeft(next * 60);
    setRunning(false);
  };

  const resetTimer = () => {
    setSecondsLeft(minutes * 60);
    setRunning(false);
  };

  const formattedTime = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(secondsLeft % 60).padStart(2, "0")}`;

  return (
    <section className="relative min-h-[350px] overflow-hidden rounded-[22px] bg-[#C8EFDF] p-6 text-[#183B3C] dark:bg-[#21483A] dark:text-white">
      <div className="relative z-10">
        <h2 className="text-2xl font-bold">Focus timer</h2>
        <p className="mt-1 text-sm opacity-80">Time for deep work</p>

        <div className="mt-8 flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => changeDuration(-5)}
            aria-label="Decrease timer by five minutes"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#183B3C] text-white transition hover:scale-105"
          >
            <span className="text-xl">−</span>
          </button>

          <span className="min-w-[110px] text-center text-3xl font-bold tabular-nums">
            {formattedTime}
          </span>

          <button
            type="button"
            onClick={() => changeDuration(5)}
            aria-label="Increase timer by five minutes"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#183B3C] text-white transition hover:scale-105"
          >
            <Plus size={19} />
          </button>
        </div>

        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (secondsLeft === 0) setSecondsLeft(minutes * 60);
              setRunning((current) => !current);
            }}
            className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#176B50] shadow-sm transition hover:bg-gray-50"
          >
            {running ? <Pause size={15} /> : <Play size={15} />}
            {running ? "Pause" : "Start focus"}
          </button>

          <button
            type="button"
            onClick={resetTimer}
            aria-label="Reset timer"
            className="rounded-full bg-white/70 p-2.5 text-[#176B50] hover:bg-white"
          >
            <RotateCcw size={16} />
          </button>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28">
        <div className="absolute bottom-0 left-0 h-20 w-full bg-[#8DCBA4] dark:bg-[#477E60]" />
        <div className="absolute bottom-0 left-[8%] h-24 w-12 rounded-t-full bg-[#38765D]" />
        <div className="absolute bottom-0 left-[22%] h-16 w-9 rounded-t-full bg-[#A5CE83]" />
        <div className="absolute bottom-0 right-[18%] h-28 w-14 rounded-t-full bg-[#2E6B55]" />
        <div className="absolute bottom-0 right-[5%] h-20 w-10 rounded-t-full bg-[#1D5948]" />
        <div className="absolute bottom-0 left-[44%] h-14 w-8 rounded-t-full bg-[#B3DDA1]" />
      </div>
    </section>
  );
}

function Dashboard({ theme, toggleTheme }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [tasks, setTasks] = useState(initialTasks);
  const [newTask, setNewTask] = useState("");
  const [search, setSearch] = useState("");
  const [selectedDate, setSelectedDate] = useState(new Date());

  const completedCount = tasks.filter((task) => task.completed).length;
  const pendingCount = tasks.length - completedCount;

  const visibleTasks = tasks.filter((task) =>
    task.title.toLowerCase().includes(search.toLowerCase())
  );

  const todayLabel = new Date().toLocaleDateString("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  const addTask = (event) => {
    event.preventDefault();
    if (!newTask.trim()) return;

    setTasks((current) => [
      {
        id: Date.now(),
        title: newTask.trim(),
        category: "Inbox",
        color: "#83A7F1",
        time: "Today",
        completed: false,
      },
      ...current,
    ]);

    setNewTask("");
  };

  const toggleTask = (id) => {
    setTasks((current) =>
      current.map((task) =>
        task.id === id ? { ...task, completed: !task.completed } : task
      )
    );
  };

  const exportSummary = () => {
    const rows = [
      ["Task", "Category", "Time", "Status"],
      ...tasks.map((task) => [
        task.title,
        task.category,
        task.time,
        task.completed ? "Completed" : "Pending",
      ]),
    ];

    const csv = rows
      .map((row) =>
        row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")
      )
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "make-it-happen-summary.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#F1F2F0] text-gray-800 dark:bg-[#101713] dark:text-white">
      <Sidebar
        mobileOpen={mobileOpen}
        closeMenu={() => setMobileOpen(false)}
      />

      <main className="min-h-screen lg:pl-[250px]">
        <header className="sticky top-0 z-30 flex min-h-[86px] items-center gap-3 bg-[#F1F2F0]/95 px-4 backdrop-blur-xl dark:bg-[#101713]/95 sm:px-7">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            className="rounded-xl bg-white p-2.5 text-gray-600 dark:bg-[#17221D] dark:text-gray-300 lg:hidden"
          >
            <Menu size={20} />
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl bg-white px-4 py-3 dark:bg-[#17221D]">
            <Search size={19} className="shrink-0 text-gray-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tasks..."
              className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-gray-400"
            />
          </div>

          <button
            type="button"
            onClick={exportSummary}
            className="hidden items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm font-medium text-gray-600 transition hover:bg-gray-50 dark:bg-[#17221D] dark:text-gray-300 sm:flex"
          >
            <Download size={17} />
            Export summary
          </button>

          <button
            type="button"
            aria-label="Notifications"
            className="relative rounded-full bg-white p-3 text-gray-600 dark:bg-[#17221D] dark:text-gray-300"
          >
            <Bell size={18} />
            <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-red-500" />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="rounded-full bg-white p-3 text-gray-600 dark:bg-[#17221D] dark:text-gray-300"
          >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#D7EBDD] text-sm font-bold text-[#176B50]">
            D
          </div>
        </header>

        <div className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 px-4 pb-8 sm:px-7 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.95fr)]">
          <div className="min-w-0 space-y-4">
            <section className="relative min-h-[300px] overflow-hidden rounded-[22px] bg-gradient-to-br from-[#A9E8DF] via-[#D7F5D9] to-[#B5E8C9] p-7 sm:min-h-[350px] sm:p-9">
              <div className="absolute -right-12 top-8 h-44 w-44 rounded-full bg-white/40 blur-2xl" />
              <div className="absolute -bottom-20 left-12 h-40 w-64 rounded-full bg-[#6DAF94]/40 blur-2xl" />

              <div className="relative z-10 max-w-[60%]">
                <p className="mb-3 text-sm font-semibold text-[#176B50]">
                  {todayLabel}
                </p>
                <h1 className="text-3xl font-bold leading-tight tracking-tight text-[#173D3B] sm:text-4xl">
                  Good morning,
                  <br />
                  let's make it happen.
                </h1>
                <p className="mt-3 text-sm text-[#315D55] sm:text-base">
                  You have {pendingCount} tasks waiting for you today.
                </p>
              </div>

              <div className="absolute bottom-0 left-0 h-[35%] w-full bg-[#77B99D]/50 [clip-path:polygon(0_55%,18%_20%,38%_75%,58%_35%,78%_70%,100%_20%,100%_100%,0_100%)]" />
              <div className="absolute bottom-0 left-0 h-[22%] w-full bg-[#4F9D83]/70 [clip-path:polygon(0_30%,25%_70%,48%_35%,72%_70%,100%_25%,100%_100%,0_100%)]" />

              <div className="absolute bottom-0 left-[16%] h-[48%] w-8 rounded-t-full bg-[#9BCB83]" />
              <div className="absolute bottom-0 left-[18%] h-8 w-1 bg-[#8D7149]" />
              <div className="absolute bottom-0 left-[31%] h-[62%] w-12 rounded-t-full bg-[#174E48]" />
              <div className="absolute bottom-0 left-[36%] h-8 w-1 bg-[#806B47]" />

              <div className="absolute bottom-6 right-5 z-10 w-[46%] rounded-2xl border border-white/60 bg-white/90 p-4 shadow-lg backdrop-blur sm:right-7 sm:w-[42%] sm:p-5">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-sm font-bold text-gray-800">Up next</p>
                  <Sparkles size={16} className="text-[#22966D]" />
                </div>

                <div className="space-y-3">
                  {tasks.filter((task) => !task.completed).slice(0, 2).map((task) => (
                    <div key={task.id} className="border-l-[3px] pl-3" style={{ borderColor: task.color }}>
                      <p className="line-clamp-2 text-xs font-semibold text-gray-700">
                        {task.title}
                      </p>
                      <p className="mt-1 text-[10px] text-gray-400">{task.time}</p>
                    </div>
                  ))}
                  {pendingCount === 0 && (
                    <p className="text-xs text-gray-500">You're all caught up!</p>
                  )}
                </div>
              </div>
            </section>

            <section className="rounded-[22px] bg-white p-4 dark:bg-[#17221D] sm:p-5">
              <form onSubmit={addTask} className="flex items-center gap-3">
                <Plus size={20} className="shrink-0 text-gray-400" />
                <input
                  value={newTask}
                  onChange={(event) => setNewTask(event.target.value)}
                  placeholder="Add a task for today..."
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-gray-400"
                />
                <button
                  type="submit"
                  aria-label="Add task"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EAF5EF] text-[#16866B] transition hover:bg-[#D6EFE1] dark:bg-[#22966D]/15 dark:text-[#70D9AE]"
                >
                  <Send size={17} />
                </button>
              </form>

              <div className="mt-4 flex flex-wrap gap-2">
                {["Inbox", "Today", "Tomorrow", "Next week"].map((item) => (
                  <span
                    key={item}
                    className="rounded-full bg-[#F3F4F2] px-3 py-2 text-xs font-medium text-gray-600 dark:bg-white/5 dark:text-gray-300"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </section>

            <section>
              <div className="mb-3 flex items-end justify-between">
                <div>
                  <h2 className="text-xl font-bold text-gray-800 dark:text-white">
                    Today's tasks
                  </h2>
                  <p className="mt-1 text-xs text-gray-400">
                    {completedCount} completed · {pendingCount} remaining
                  </p>
                </div>
                <Link
                  to="/dashboard/tasks"
                  className="text-sm font-semibold text-[#16866B] hover:underline"
                >
                  View all
                </Link>
              </div>

              <div className="rounded-[22px] bg-white px-4 dark:bg-[#17221D] sm:px-5">
                {visibleTasks.length === 0 ? (
                  <div className="py-10 text-center">
                    <Search className="mx-auto mb-3 text-gray-300" size={25} />
                    <p className="text-sm text-gray-500">No matching tasks found.</p>
                  </div>
                ) : (
                  visibleTasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center gap-3 border-b border-gray-100 py-4 last:border-0 dark:border-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => toggleTask(task.id)}
                        aria-label={task.completed ? "Reopen task" : "Complete task"}
                        className="shrink-0 text-gray-300 hover:text-[#22966D]"
                      >
                        {task.completed ? (
                          <CheckCircle2 size={21} className="text-[#22966D]" />
                        ) : (
                          <Circle size={21} />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-sm font-medium ${
                          task.completed
                            ? "text-gray-400 line-through"
                            : "text-gray-800 dark:text-white"
                        }`}>
                          {task.title}
                        </p>
                        <div className="mt-1.5 flex items-center gap-2">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: task.color }}
                          />
                          <span className="text-xs text-gray-400">{task.category}</span>
                        </div>
                      </div>

                      <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                        {task.time}
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-gray-300" />
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          <div className="min-w-0 space-y-4">
            <MiniCalendar
              selectedDate={selectedDate}
              setSelectedDate={setSelectedDate}
            />

            <FocusTimer />

            <section className="rounded-[22px] bg-white p-5 dark:bg-[#17221D]">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-gray-800 dark:text-white">
                  Your progress
                </h2>
                <Target size={18} className="text-[#22966D]" />
              </div>
              <div className="mt-4 flex items-end justify-between">
                <p className="text-3xl font-bold text-gray-900 dark:text-white">
                  {tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0}%
                </p>
                <p className="text-xs text-gray-400">
                  {completedCount} of {tasks.length} tasks completed
                </p>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-[#22966D] transition-all"
                  style={{
                    width: `${tasks.length ? (completedCount / tasks.length) * 100 : 0}%`,
                  }}
                />
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

export default Dashboard;
