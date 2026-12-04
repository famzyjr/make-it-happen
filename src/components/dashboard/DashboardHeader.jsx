
import {
  Menu,
  CalendarDays,
  CheckSquare,
  Clock3,
  ChartNoAxesCombined,
  Command,
} from "lucide-react";

const topNavigation = [
  { name: "Planner", icon: CalendarDays },
  { name: "My Tasks", icon: CheckSquare },
  { name: "Schedule", icon: Clock3 },
  { name: "Progress", icon: ChartNoAxesCombined },
];

export default function DashboardHeader({
  onMenuClick,
  onNavigate,
  activeSection = "Planner",
  user,
}) {
  return (
    <header className="sticky top-0 z-30 flex min-h-[72px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
      {/* Brand and mobile menu */}
      <div className="flex shrink-0 items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          aria-controls="dashboard-sidebar"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 lg:hidden"
        >
          <Menu size={21} aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-indigo text-white">
            <Command size={19} aria-hidden="true" />
          </span>

          <span className="hidden font-heading text-base font-extrabold text-ink sm:inline">
            Make It <span className="text-indigo">Happen.</span>
          </span>
        </div>
      </div>

      {/* Main navigation */}
      <nav
        aria-label="Main workspace navigation"
        className="hidden items-center gap-1 md:flex"
      >
        {topNavigation.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.name;

          return (
            <button
              key={item.name}
              type="button"
              onClick={() => onNavigate?.(item.name)}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 motion-reduce:transition-none ${
                isActive
                  ? "bg-brand-50 text-brand-700"
                  : "text-slate-600 hover:bg-slate-50 hover:text-ink"
              }`}
            >
              <Icon size={17} aria-hidden="true" />
              {item.name}
            </button>
          );
        })}
      </nav>

      {/* User profile */}
      <div className="flex shrink-0 items-center gap-3">
        <div className="hidden text-right sm:block">
          <p className="max-w-32 truncate text-sm font-semibold text-ink">
            {user?.name || "User"}
          </p>
          <p className="text-xs text-muted">My workspace</p>
        </div>

        <div
          className="flex size-9 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-700"
          role="img"
          aria-label={`Signed in as ${user?.name || "User"}`}
        >
          {user?.name?.charAt(0).toUpperCase() || "U"}
        </div>
      </div>
    </header>
  );
}
