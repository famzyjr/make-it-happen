
import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import {
  loginUser,
  registerUser,
  getCurrentUser,
  logoutUser,
} from "../services/authService";

import { TOKEN_KEY } from "../services/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore and validate an existing session on page refresh.
  useEffect(() => {
    async function restoreSession() {
      const token = localStorage.getItem(TOKEN_KEY);

      if (!token) {
        setIsLoading(false);
        return;
      }

      try {
        const currentUser = await getCurrentUser(token);
        setUser(currentUser);
      } catch (error) {
        console.error("Session validation failed:", error);

       if (error.status === 401) {
          localStorage.removeItem(TOKEN_KEY);
        }
      } finally {
        setIsLoading(false);
      }
    }

    restoreSession();
  }, []);

  async function login(credentials) {
    const response = await loginUser(credentials);

    localStorage.setItem(TOKEN_KEY, response.access_token);
    setUser(response.user);

    return response.user;
  }

  async function register(userData) {
    const response = await registerUser(userData);

    localStorage.setItem(TOKEN_KEY, response.access_token);
    setUser(response.user);

    return response.user;
  }

  async function logout() {
    const token = localStorage.getItem(TOKEN_KEY);

    try {
      if (token) {
        await logoutUser(token);
      }
    } finally {
      localStorage.removeItem(TOKEN_KEY);
      setUser(null);
    }
  }

  const value = {
    user,
    isAuthenticated: Boolean(user),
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

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}
