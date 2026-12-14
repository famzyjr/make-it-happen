import { Routes, Route, Navigate } from "react-router-dom";
import LandingPage from "./pages/LandingPage";
import LoginPage from "./components/Auth/LoginPage";
import RegisterPage from "./components/Auth/RegisterPage";
import ForgotPasswordPage from "./components/Auth/ForgotPasswordPage";
import AccountPage from "./pages/AccountPage";
import CapturePage from "./pages/CapturePage";
import PlannerPage from "./pages/PlannerPage";
import TodayPage from "./pages/TodayPage";
import TaskDetailsPage from "./pages/TaskDetailsPage";
import TaskManagement from "./components/tasks/TaskManagement";
import DashboardLayout from "./layouts/DashboardLayout";
import { PageContainer } from "./components/ui/Page";
import { useAuth } from "./context/AuthContext";
import ProtectedRoute from "./routes/ProtectedRoute";
import { DEFAULT_WORKSPACE_PATH } from "./routes/workspacePaths";

function App() {
  const { isAuthenticated } = useAuth();

  return (
    <Routes>
      <Route path="/" element={isAuthenticated ? <Navigate to={DEFAULT_WORKSPACE_PATH} replace /> : <LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<DashboardLayout />}>
          <Route path="/today" element={<TodayPage />} />
          <Route path="/tasks" element={<PageContainer><TaskManagement /></PageContainer>} />
          <Route path="/tasks/:id" element={<TaskDetailsPage />} />
          <Route path="/capture" element={<PageContainer width="narrow"><CapturePage /></PageContainer>} />
          <Route path="/calendar" element={<PlannerPage />} />
          <Route path="/settings" element={<AccountPage />} />
          <Route path="/dashboard" element={<Navigate to="/calendar" replace />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
