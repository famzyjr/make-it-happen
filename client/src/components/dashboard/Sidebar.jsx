
import { Link } from "react-router-dom";
import {
    Calendar,
  CalendarDays,
  Sparkles,
  CheckSquare,
  Inbox,
  Clock3,
  NotebookPen,
  BookOpen,
  Bell,
  ChartNoAxesCombined,
  Settings,
  Command,
  X,
  LogOut,
} from "lucide-react";



const navigation = [
  { name: "Planner", icon: CalendarDays },
  { name: "AI Organiser", icon: Sparkles, featured: true },
  { name: "My Tasks", icon: CheckSquare },
  { name: "Capture", icon: Inbox },
  { name: "Calendar", icon: Calendar },
  { name: "Schedule", icon: Clock3 },
];

const workspace = [
  { name: "Notes", icon: NotebookPen },
  { name: "Resources", icon: BookOpen },
  { name: "Reminders", icon: Bell },
  { name: "Progress", icon: ChartNoAxesCombined },
  { name: "Settings", icon: Settings },
];


export default function Sidebar({
  activeSection,
  onNavigate,
  isMobileOpen,
  onClose,
  onLogout,
  user,
}) {
  function renderNavigation(items) {
    return items.map((item) => {
      const Icon = item.icon;
      const active = activeSection === item.name;

      return (
        <button
          key={item.name}
          type="button"
          onClick={() => {
            onNavigate(item.name);
            onClose();
          }}
          aria-label={item.name}
          aria-current={active ? "page" : undefined}
          title={item.name}
          className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 motion-reduce:transition-none lg:justify-center ${
            active
              ? "bg-brand-50 text-brand-700"
              : "text-slate-600 hover:bg-slate-50 hover:text-ink"
          }`}
        >
          <Icon
            size={20}
            aria-hidden="true"
            className={`shrink-0 ${
              active ? "text-indigo" : "text-slate-500"
            }`}
          />

          <span className="flex-1 lg:hidden">{item.name}</span>

          {item.featured && (
            <span className="rounded-full bg-brand-100 px-2 py-1 text-[9px] font-bold uppercase text-brand-700 lg:hidden">
              AI
            </span>
          )}

          <span className="pointer-events-none absolute left-full z-50 ml-3 hidden whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 lg:block">
            {item.name}
            {item.featured ? " · AI" : ""}
          </span>
        </button>
      );
    });
  }

  const initials = user?.name
    ? user.name.charAt(0).toUpperCase()
    : "U";

  return (
    <>
      {isMobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden"
        />
      )}

      <aside
        id="dashboard-sidebar"
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-100 bg-white px-4 py-5 shadow-xl transition-transform duration-300 motion-reduce:transition-none lg:w-[76px] lg:translate-x-0 lg:px-3 lg:shadow-none ${ 
          isMobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand */}
        <div className="mb-8 flex items-center justify-between lg:justify-center">
          <Link
            to="/dashboard"
            onClick={() => {
              onNavigate("Planner");
              onClose();
            }}
            aria-label="Make It Happen Planner"
            title="Make It Happen"
            className="flex items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo text-white">
              <Command size={21} aria-hidden="true" />
            </span>

            <span className="font-heading text-lg font-extrabold text-ink lg:hidden">
              Make It <span className="text-indigo">Happen.</span>
            </span>
          </Link>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="rounded-lg p-2 text-muted hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 lg:hidden"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Navigation */}
        <div className="flex-1 space-y-7 overflow-y-auto">
          <div>
            <p className="mb-3 px-2 text-[10px] font-bold uppercase tracking-widest text-slate-400 lg:sr-only">
              Main menu
            </p>

            <nav aria-label="Main menu" className="space-y-2">
              {renderNavigation(navigation)}
            </nav>
          </div>

          <div>
            <div className="mb-3 border-t border-slate-100 lg:mx-1" />

            <p className="mb-3 px-2 text-[10px] font-bold uppercase tracking-widest text-slate-400 lg:sr-only">
              Your workspace
            </p>

            <nav aria-label="Your workspace" className="space-y-2">
              {renderNavigation(workspace)}
            </nav>
          </div>
        </div>

        {/* User profile and logout */}
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div
            className="flex items-center gap-3 rounded-xl bg-slate-50 p-2 lg:justify-center"
            title={user?.name || "User profile"}
          >
            <div
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-700"
              aria-hidden="true"
            >
              {initials}
            </div>

            <div className="min-w-0 flex-1 lg:hidden">
              <p className="truncate text-sm font-bold text-ink">
                {user?.name || "User"}
              </p>
              <p className="truncate text-xs text-muted">
                {user?.email || "user@example.com"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            className="group relative mt-3 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-slate-600 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 lg:justify-center motion-reduce:transition-none"
          >
            <LogOut size={19} aria-hidden="true" />
            <span className="lg:hidden">Sign out</span>

            <span className="pointer-events-none absolute left-full z-50 ml-3 hidden whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white opacity-0 shadow-lg group-hover:opacity-100 group-focus-visible:opacity-100 lg:block">
              Sign out
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}
