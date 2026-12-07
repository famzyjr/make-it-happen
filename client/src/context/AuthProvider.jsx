import { useEffect, useState } from "react";

import { authService } from "../services/authService";
import { AuthContext } from "./AuthContext";

const STORAGE_KEY = "make-it-happen-auth";

function getStoredSession() {
  try {
    const storedSession = localStorage.getItem(STORAGE_KEY);

    if (!storedSession) {
      return null;
    }

    const session = JSON.parse(storedSession);

    if (!session?.token || !session?.user) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(getStoredSession);
  const [isLoading, setIsLoading] = useState(
    () => Boolean(getStoredSession()?.token)
  );

  useEffect(() => {
    if (session) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [session]);

  useEffect(() => {
    const storedSession = getStoredSession();

    if (!storedSession?.token) {
      return undefined;
    }

    let isCancelled = false;

    authService
      .me(storedSession.token)
      .then((user) => {
        if (!isCancelled) {
          setSession({ token: storedSession.token, user });
        }
      })
      .catch((error) => {
        // Keep the saved session on network errors; clear it only when the
        // server explicitly rejects the token.
        if (
          !isCancelled &&
          (error.status === 401 || error.status === 403)
        ) {
          setSession(null);
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  async function register({ name, email, password }) {
    const data = await authService.register({
      name,
      email,
      password,
    });

    setSession({ token: data.access_token, user: data.user });
    return data.user;
  }

  async function login({ email, password }) {
    const data = await authService.login({ email, password });

    setSession({ token: data.access_token, user: data.user });
    return data.user;
  }

  async function logout() {
    const token = session?.token;

    setSession(null);

    if (token) {
      try {
        await authService.logout(token);
      } catch {
        // The local session is already cleared; ignore network errors.
      }
    }
  }

  const value = {
    user: session?.user ?? null,
    token: session?.token ?? null,
    isAuthenticated: Boolean(session?.user && session?.token),
    isLoading,
    login,
    register,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
