import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  getCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
} from "../services/authService";
import { TOKEN_KEY } from "../services/api";
import { clearLegacySensitiveStorage } from "../services/sessionStorage";

const AuthContext = createContext(null);
const AUTH_CHANNEL_NAME = "make-it-happen-auth-session";
const AUTH_SIGNAL_KEY = "make-it-happen-auth-signal";
const INITIAL_STATE = {
  status: "hydrating",
  user: null,
  session: null,
  validationError: "",
  logoutStatus: null,
};

function createId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function readStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function removeStoredTokenIfCurrent(token) {
  if (!token) return false;

  try {
    if (localStorage.getItem(TOKEN_KEY) !== token) return false;
    localStorage.removeItem(TOKEN_KEY);
    return true;
  } catch {
    return false;
  }
}

function isAbortError(error) {
  return error?.name === "AbortError";
}

function makeSupersededError() {
  const error = new Error("This authentication transition was superseded.");
  error.name = "SessionTransitionSupersededError";
  return error;
}

export function AuthProvider({ children }) {
  const [authState, setAuthState] = useState(INITIAL_STATE);
  const authStateRef = useRef(INITIAL_STATE);
  const generationRef = useRef(0);
  const currentSessionRef = useRef(null);
  const authOperationControllerRef = useRef(null);
  const channelRef = useRef(null);
  const sourceIdRef = useRef(createId());
  const seenEventIdsRef = useRef(new Set());
  const reconcileRef = useRef(null);

  const commitState = useCallback((nextState) => {
    authStateRef.current = nextState;
    setAuthState(nextState);
  }, []);

  const publishSessionChange = useCallback(() => {
    const event = {
      sourceId: sourceIdRef.current,
      eventId: createId(),
    };

    channelRef.current?.postMessage(event);

    try {
      localStorage.setItem(AUTH_SIGNAL_KEY, JSON.stringify(event));
    } catch {
      // This tab remains isolated even when cross-tab signaling is unavailable.
    }
  }, []);

  const beginTransition = useCallback((
    status,
    { removeToken, logoutStatus = null, announce = true } = {}
  ) => {
    generationRef.current += 1;
    authOperationControllerRef.current?.abort();
    authOperationControllerRef.current = null;

    const previousSession = currentSessionRef.current;
    currentSessionRef.current = null;
    previousSession?.controller.abort();

    if (removeToken) removeStoredTokenIfCurrent(removeToken);
    clearLegacySensitiveStorage();

    commitState({
      status,
      user: null,
      session: null,
      validationError: "",
      logoutStatus,
    });

    if (announce) publishSessionChange();
    return generationRef.current;
  }, [commitState, publishSessionChange]);

  const createSession = useCallback((user, token) => {
    const controller = new AbortController();
    const session = {
      id: createId(),
      userId: user.id,
      token,
      signal: controller.signal,
      controller,
    };

    session.isCurrent = () => {
      const active = currentSessionRef.current;
      return (
        active?.id === session.id &&
        active.token === token &&
        !controller.signal.aborted &&
        readStoredToken() === token
      );
    };

    session.onCredentialMismatch = () => {
      const active = currentSessionRef.current;
      if (active?.id === session.id && readStoredToken() !== token) {
        void reconcileRef.current?.();
      }
    };

    session.invalidateIfCurrent = () => {
      if (!session.isCurrent()) return false;
      beginTransition("anonymous", { removeToken: token });
      return true;
    };

    return session;
  }, [beginTransition]);

  const validateStoredToken = useCallback(async (token, generation, controller) => {
    if (!token) {
      if (generationRef.current === generation) {
        currentSessionRef.current = null;
        commitState({ ...INITIAL_STATE, status: "anonymous" });
      }
      return null;
    }

    try {
      const user = await getCurrentUser(token, controller.signal);

      if (generationRef.current !== generation || controller.signal.aborted) {
        return null;
      }

      if (readStoredToken() !== token) {
        void reconcileRef.current?.();
        return null;
      }

      const session = createSession(user, token);
      currentSessionRef.current = session;
      commitState({
        status: "authenticated",
        user,
        session,
        validationError: "",
        logoutStatus: null,
      });
      return user;
    } catch (error) {
      if (generationRef.current !== generation || isAbortError(error)) {
        return null;
      }

      if (readStoredToken() !== token) {
        void reconcileRef.current?.();
        return null;
      }

      currentSessionRef.current = null;

      if (error.status === 401) {
        removeStoredTokenIfCurrent(token);
        clearLegacySensitiveStorage();
        commitState({ ...INITIAL_STATE, status: "anonymous" });
        publishSessionChange();
      } else {
        commitState({
          status: "validation-error",
          user: null,
          session: null,
          validationError:
            error.message || "Unable to verify your session. Try again.",
          logoutStatus: null,
        });
      }

      return null;
    } finally {
      if (authOperationControllerRef.current === controller) {
        authOperationControllerRef.current = null;
      }
    }
  }, [commitState, createSession, publishSessionChange]);

  const reconcileExternalSession = useCallback(() => {
    const generation = beginTransition("hydrating", { announce: false });
    const controller = new AbortController();
    authOperationControllerRef.current = controller;
    return validateStoredToken(readStoredToken(), generation, controller);
  }, [beginTransition, validateStoredToken]);


  const retrySession = useCallback(() => {
    const generation = beginTransition("hydrating", { announce: false });
    const controller = new AbortController();
    authOperationControllerRef.current = controller;
    return validateStoredToken(readStoredToken(), generation, controller);
  }, [beginTransition, validateStoredToken]);

  const authenticate = useCallback(async (service, payload) => {
    const previousToken = readStoredToken();
    const generation = beginTransition("authenticating", {
      removeToken: previousToken,
    });
    const expectedStoredToken = readStoredToken();
    const controller = new AbortController();
    authOperationControllerRef.current = controller;

    try {
      const response = await service(payload, controller.signal);

      if (
        generationRef.current !== generation ||
        controller.signal.aborted
      ) {
        throw makeSupersededError();
      }

      if (readStoredToken() !== expectedStoredToken) {
        void reconcileRef.current?.();
        throw makeSupersededError();
      }

      localStorage.setItem(TOKEN_KEY, response.access_token);
      const session = createSession(response.user, response.access_token);
      currentSessionRef.current = session;
      commitState({
        status: "authenticated",
        user: response.user,
        session,
        validationError: "",
        logoutStatus: null,
      });
      publishSessionChange();
      return response.user;
    } catch (error) {
      if (generationRef.current === generation) {
        currentSessionRef.current = null;
        commitState({ ...INITIAL_STATE, status: "anonymous" });
      }
      throw error;
    } finally {
      if (authOperationControllerRef.current === controller) {
        authOperationControllerRef.current = null;
      }
    }
  }, [beginTransition, commitState, createSession, publishSessionChange]);

  const login = useCallback(
    (credentials) => authenticate(loginUser, credentials),
    [authenticate]
  );

  const register = useCallback(
    (userData) => authenticate(registerUser, userData),
    [authenticate]
  );

  const logout = useCallback(async () => {
    const activeSession = currentSessionRef.current;
    const token = activeSession?.token ?? readStoredToken();
    const generation = beginTransition("anonymous", {
      removeToken: token,
      logoutStatus: token ? { status: "pending" } : null,
    });

    if (!token) return { revocation: "not-needed" };

    try {
      await logoutUser(token);

      if (generationRef.current === generation) {
        commitState({
          ...authStateRef.current,
          logoutStatus: { status: "confirmed" },
        });
      }

      return { revocation: "confirmed" };
    } catch (error) {
      if (generationRef.current === generation) {
        commitState({
          ...authStateRef.current,
          logoutStatus: {
            status: "unconfirmed",
            message:
              "You are signed out on this device, but server revocation could not be confirmed.",
          },
        });
      }

      return { revocation: "unconfirmed", error };
    }
  }, [beginTransition, commitState]);

  useEffect(() => {
    const generation = ++generationRef.current;
    const controller = new AbortController();
    authOperationControllerRef.current = controller;
    clearLegacySensitiveStorage();

    void validateStoredToken(readStoredToken(), generation, controller);

    return () => {
      controller.abort();
      if (authOperationControllerRef.current === controller) {
        authOperationControllerRef.current = null;
      }
      if (generationRef.current === generation) {
        generationRef.current += 1;
      }
    };
  }, [validateStoredToken]);

  useEffect(() => {
    reconcileRef.current = reconcileExternalSession;

    const onSessionChange = (event) => {
      const message = event?.data ?? (() => {
        try {
          return JSON.parse(event.newValue || "null");
        } catch {
          return null;
        }
      })();

      if (
        !message?.eventId ||
        message.sourceId === sourceIdRef.current ||
        seenEventIdsRef.current.has(message.eventId)
      ) {
        return;
      }

      seenEventIdsRef.current.add(message.eventId);
      if (seenEventIdsRef.current.size > 100) {
        seenEventIdsRef.current.delete(seenEventIdsRef.current.values().next().value);
      }

      void reconcileExternalSession();
    };

    const onStorage = (event) => {
      if (event.key === AUTH_SIGNAL_KEY) onSessionChange(event);
    };

    window.addEventListener("storage", onStorage);

    let channel = null;
    if (typeof window.BroadcastChannel === "function") {
      channel = new window.BroadcastChannel(AUTH_CHANNEL_NAME);
      channelRef.current = channel;
      channel.addEventListener("message", onSessionChange);
    }

    return () => {
      window.removeEventListener("storage", onStorage);
      if (channel) {
        channel.removeEventListener("message", onSessionChange);
        channel.close();
        if (channelRef.current === channel) channelRef.current = null;
      }
    };
  }, [reconcileExternalSession]);

  const value = {
    user: authState.user,
    session: authState.session,
    authStatus: authState.status,
    validationError: authState.validationError,
    logoutStatus: authState.logoutStatus,
    isAuthenticated:
      authState.status === "authenticated" && Boolean(authState.session),
    isLoading:
      authState.status === "hydrating" ||
      authState.status === "authenticating",
    login,
    register,
    logout,
    retrySession,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}
