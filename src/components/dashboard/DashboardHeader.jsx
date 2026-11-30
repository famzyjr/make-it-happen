
import {
  Menu,
  Search,
  Bell,
  Command,
} from "lucide-react";

export default function DashboardHeader({
  onMenuClick,
  user,
}) {
  return (
    <header className="sticky top-0 z-30 flex h-20 items-center justify-between border-b border-slate-100 bg-white/90 px-4 backdrop-blur-xl sm:px-8">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open dashboard navigation"
          aria-controls="dashboard-sidebar"
          className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-600 lg:hidden"
        >
          <Menu size={22} aria-hidden="true" />
        </button>

        <div className="lg:hidden">
          <Command
            size={23}
            className="text-brand-600"
            aria-hidden="true"
          />
        </div>

        <div className="hidden sm:block">
          <h1 className="font-heading text-lg font-bold text-ink">
            Your workspace
          </h1>
          <p className="text-xs text-muted">
            Let's make today count.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-4">
        <label className="relative hidden md:block">
          <span className="sr-only">Search your workspace</span>
          <Search
            size={17}
            aria-hidden="true"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />

          <input
            type="search"
            placeholder="Search anything..."
            className="w-64 rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-brand-600 focus:bg-white focus:ring-2 focus:ring-brand-100"
          />
        </label>

        <button
          type="button"
          aria-label="Notifications"
          className="relative rounded-xl border border-slate-100 p-2.5 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600"
        >
          <Bell size={19} aria-hidden="true" />
          <span
            className="absolute right-2 top-2 h-2 w-2 rounded-full bg-brand-500"
            aria-hidden="true"
          />
        </button>

        <div
          className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-100 font-bold text-brand-700"
          aria-label={`Signed in as ${user?.name || "User"}`}
          role="img"
        >
          {user?.name?.charAt(0).toUpperCase() || "U"}
        </div>
      </div>
    </header>
  );
}
