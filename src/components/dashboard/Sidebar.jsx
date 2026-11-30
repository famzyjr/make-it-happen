
import {
  LayoutDashboard,
  Sparkles,
  CheckSquare,
  Inbox,
  CalendarDays,
  Clock3,
  NotebookPen,
  BookOpen,
  Bell,
  ChartNoAxesCombined,
  Settings,
  Command,
  X,
  ChevronLeft,
} from "lucide-react";

const navigation = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "AI Organiser", icon: Sparkles, featured: true },
  { name: "My Tasks", icon: CheckSquare },
  { name: "Capture", icon: Inbox },
  { name: "Calendar", icon: CalendarDays },
  { name: "Schedule", icon: Clock3 },
];

const workspace = [
  { name: "Notes", icon: NotebookPen },
  { name: "Resources", icon: BookOpen },
  { name: "Reminders", icon: Bell },
  { name: "Progress", icon: ChartNoAxesCombined },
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
          aria-current={active ? "page" : undefined}
          className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
            active
              ? "bg-brand-50 text-brand-700"
              : "text-slate-600 hover:bg-slate-50 hover:text-ink"
          }`}
        >
          <Icon
            size={19}
            aria-hidden="true"
            className={active ? "text-brand-600" : ""}
          />

          <span className="flex-1">{item.name}</span>

          {item.featured && (
            <span className="rounded-full bg-brand-100 px-2 py-1 text-[9px] font-bold uppercase text-brand-700">
              AI
            </span>
          )}
        </button>
      );
    });
  }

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
        aria-label="Dashboard navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-100 bg-white px-5 py-6 transition-transform duration-300 lg:translate-x-0 ${
          isMobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Logo */}
        <div className="mb-10 flex items-center justify-between">
          <a
            href="/dashboard"
            className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white">
              <Command size={21} aria-hidden="true" />
            </span>

            <span className="font-heading text-lg font-extrabold text-ink">
              Make It <span className="text-brand-600">Happen.</span>
            </span>
          </a>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="rounded-lg p-2 text-muted hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-600 lg:hidden"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Main navigation */}
        <div className="flex-1 overflow-y-auto">
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Main menu
          </p>

          <nav aria-label="Main menu" className="space-y-1">
            {renderNavigation(navigation)}
          </nav>

          <div className="my-7 border-t border-slate-100" />

          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Your workspace
          </p>

          <nav aria-label="Workspace menu" className="space-y-1">
            {renderNavigation(workspace)}
          </nav>
        </div>

        {/* User profile */}
        <div className="mt-5 border-t border-slate-100 pt-5">
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-700"
              aria-hidden="true"
            >
              {user?.name?.charAt(0).toUpperCase() || "U"}
            </div>

            <div className="min-w-0 flex-1">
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
            className="mt-3 flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-600 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
          >
            <Settings size={18} aria-hidden="true" />
            Settings / Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
