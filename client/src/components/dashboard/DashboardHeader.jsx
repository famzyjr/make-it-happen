
import {
  Menu,
 
  Command,
} from "lucide-react";



export default function DashboardHeader({
  onMenuClick,
  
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
