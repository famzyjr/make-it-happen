import { useState } from "react";
import { useNavigate } from "react-router-dom";

import Sidebar from "../components/dashboard/Sidebar";
import DashboardHeader from "../components/dashboard/DashboardHeader";
import AIOrganiser from "../components/ai-organiser/AiOrganiser";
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
          className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8"
        >
          {activeSection === "Overview" ? (
            children
          ) : activeSection === "AI Organiser" ? (
            <AIOrganiser />
          ) : (
            <section>
              <h1 className="text-2xl font-bold text-gray-900">
                {activeSection}
              </h1>
              <p className="mt-2 text-sm text-gray-500">
                This workspace is coming next.
              </p>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
