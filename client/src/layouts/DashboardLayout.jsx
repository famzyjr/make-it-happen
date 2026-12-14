import { useEffect, useRef } from "react";
import { CalendarDays, Inbox, ListTodo, Sun } from "lucide-react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import Brand from "../components/ui/Brand";
import { useAuth } from "../context/AuthContext";

const destinations = [
  { to: "/today", label: "Today", icon: Sun },
  { to: "/tasks", label: "My Tasks", icon: ListTodo },
  { to: "/capture", label: "Capture", icon: Inbox },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
];

function PrimaryNavigation({ className }) {
  return (
    <nav aria-label="Primary navigation" className={className}>
      {destinations.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className="app-nav-link">
          <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

function AccountLink({ user, compact = false }) {
  const accountLabel = user?.name || user?.email || "Account";
  const initial = Array.from(accountLabel.trim())[0]?.toUpperCase() || "A";

  return (
    <NavLink
      to="/settings"
      aria-label="Account settings"
      className={`app-account-link ui-button ui-button--ghost ${compact ? "ui-icon-button" : "w-full justify-start overflow-hidden px-2 text-left"}`}
    >
      <span className="app-avatar" aria-hidden="true">{initial}</span>
      {!compact && (
        <span className="min-w-0">
          <span className="block truncate text-ink">{accountLabel}</span>
          <span className="block text-xs font-medium text-primary">Account settings</span>
        </span>
      )}
    </NavLink>
  );
}

export default function DashboardLayout() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const mainRef = useRef(null);
  const previousPath = useRef(pathname);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    mainRef.current?.focus();
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="app-frame">
      <a href="#main-content" className="app-skip ui-button ui-button--primary">Skip to content</a>
      <aside className="app-sidebar">
        <Brand to="/today" />
        <PrimaryNavigation className="grid gap-1" />
        <div className="mt-auto border-t border-line pt-3">
          <AccountLink user={user} />
        </div>
      </aside>

      <header className="app-mobile-header">
        <Brand to="/today" />
        <AccountLink user={user} compact />
      </header>

      <main id="main-content" tabIndex={-1} ref={mainRef} className="app-main">
        <Outlet />
      </main>

      <PrimaryNavigation className="app-bottom-nav" />
    </div>
  );
}
