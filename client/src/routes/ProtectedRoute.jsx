import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../context/AuthContext";
import SessionBoundary from "../context/SessionBoundary";

export default function ProtectedRoute() {
  const {
    authStatus,
    isAuthenticated,
    isLoading,
    retrySession,
    validationError,
  } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page text-sm font-medium text-muted">
        Checking your session...
      </div>
    );
  }

  if (authStatus === "validation-error") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-page px-6 text-center">
        <p className="text-sm font-medium text-muted" role="alert">
          {validationError || "Your session could not be verified."}
        </p>
        <button
          type="button"
          onClick={() => void retrySession()}
          className="rounded-lg bg-indigo px-4 py-2 text-sm font-semibold text-white"
        >
          Retry session check
        </button>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate to="/login" replace state={{ from: location }} />
    );
  }

  return (
    <SessionBoundary>
      <Outlet />
    </SessionBoundary>
  );
}
