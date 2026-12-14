import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../context/AuthContext";
import SessionBoundary from "../context/SessionBoundary";
import { ErrorState, LoadingState } from "../components/ui/Feedback";

export default function ProtectedRoute() {
  const {
    authStatus,
    isAuthenticated,
    isLoading,
    logoutStatus,
    retrySession,
    validationError,
  } = useAuth();
  const location = useLocation();

  if (isLoading || authStatus === "validation-error") {
    return (
      <main className="grid min-h-dvh place-items-center px-4">
        {isLoading ? (
          <LoadingState>Checking your session...</LoadingState>
        ) : (
          <ErrorState onRetry={() => void retrySession()} retryLabel="Retry session check">
            {validationError || "Your session could not be verified."}
          </ErrorState>
        )}
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate to="/login" replace state={logoutStatus ? null : { from: location }} />
    );
  }

  return (
    <SessionBoundary>
      <Outlet />
    </SessionBoundary>
  );
}
