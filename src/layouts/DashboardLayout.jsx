
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import Sidebar from "../components/dashboard/Sidebar";
import DashboardHeader from "../components/dashboard/DashboardHeader";
import { useAuth } from "../context/AuthContext";

export default function DashboardLayout({ children }) {
  const [activeSection, setActiveSection] = useState("Overview");
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  function handleNavigation(section) {
    setActiveSection(section);
  }

  const isOverview = activeSection === "Overview";

  return (
    <div className="min-h-screen bg-page">
      <Sidebar
        activeSection={activeSection}
        onNavigate={handleNavigation}
        isMobileOpen={isMobileOpen}
        onClose={() => setIsMobileOpen(false)}
        onLogout={handleLogout}
        user={user}
      />

      <div className="min-h-screen lg:pl-64">
        <DashboardHeader
          user={user}
          onMenuClick={() => setIsMobileOpen(true)}
        />

        <main
          id="main-content"
          tabIndex="-1"
          className="mx-auto max-w-[1600px] p-4 outline-none sm:p-6 lg:p-8"
        >
          {isOverview ? (
            children
          ) : (
            <section
              aria-live="polite"
              className="rounded-2xl border border-slate-100 bg-white p-8"
            >
              <p className="text-sm font-semibold text-brand-700">
                Make It Happen workspace
              </p>

              <h2 className="mt-3 font-heading text-2xl font-bold text-ink">
                {activeSection}
              </h2>

              <p className="mt-2 max-w-lg text-sm leading-6 text-muted">
                This section will have its own dedicated interactive
                workspace. We're building each feature separately.
              </p>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
