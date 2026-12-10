
import { useState } from "react";
import { useNavigate } from "react-router-dom";


import DashboardHeader from "../components/dashboard/DashboardHeader";
import TaskManagement from "../components/tasks/TaskManagement";
import CapturePage from "../pages/CapturePage";
import { useAuth } from "../context/AuthContext";

export default function DashboardLayout({ children}) {
  
  const [activeSection, setActiveSection] = useState("Planner");
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  function handleNavigation(section) {
    setActiveSection(section);
    setIsMobileOpen(false);
  }

  function renderWorkspace() {
    switch (activeSection) {
      case "Planner":
        return children;

      case "My Tasks":
        return <TaskManagement />;
        case "Capture":
          return <CapturePage />;

      default:
        return (
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h1 className="text-xl font-bold text-slate-900">
              {activeSection}
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              We're building this part of your workspace next.
            </p>
          </section>
        );
    }
  }

  return (
    <div className="min-h-screen bg-page">
      
      <div className=" min-h-screen bg-page">
        <DashboardHeader
          user={user}
          onMenuClick={() => setIsMobileOpen(true)}
        />

      <main
  id="main-content"
  tabIndex="-1"
  className="h-[calc(100dvh-64px)] min-h-0 min-w-0 p-2 sm:p-3 lg:p-4"
>
  {renderWorkspace()}
</main>
      </div>
    </div>
  );
}
