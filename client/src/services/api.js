const DEFAULT_API_BASE_URL = "http://localhost:8000";

const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? DEFAULT_API_BASE_URL : "")
).replace(/\/+$/, "");

export const TOKEN_KEY = "make-it-happen-token";

export class SessionChangedError extends Error {
  constructor() {
    super("The authenticated session changed before this request completed.");
    this.name = "SessionChangedError";
  }
}

function assertSessionCurrent(session) {
  if (session && !session.isCurrent()) {
    session.onCredentialMismatch?.();
    throw new SessionChangedError();
  }
}

export async function apiRequest(endpoint, options = {}) {
  if (!API_BASE_URL) {
    throw new Error(
      "Backend API URL is not configured. Please contact the administrator."
    );
  }

  const {
    token,
    session,
    signal,
    ...fetchOptions
  } = options;
  const credential = session?.token ?? token;

  assertSessionCurrent(session);

  const headers = {
    ...fetchOptions.headers,
  };

  if (fetchOptions.body && !(fetchOptions.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  if (credential) {
    headers.Authorization = `Bearer ${credential}`;
  }

  let response;

  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...fetchOptions,
      headers,
      signal: signal ?? session?.signal,
    });
  } catch (error) {
    assertSessionCurrent(session);

    if (error?.name === "AbortError") {
      throw error;
    }

    throw new Error(
      "Unable to reach the server. Check your connection and try again.",
      { cause: error }
    );
  }

  assertSessionCurrent(session);

  if (response.status === 204) {
    return null;
  }

  const data = await response.json().catch(() => null);
  assertSessionCurrent(session);

  if (!response.ok) {
    let message = data?.detail || data?.message;

    if (Array.isArray(message)) {
      message = message.map((item) => item.msg).join(", ");
    }

    const error = new Error(
      message || `Request failed with status ${response.status}`
    );

    error.status = response.status;
    error.details = data;

    if (response.status === 401 && session?.isCurrent()) {
      session.invalidateIfCurrent?.();
    }

    throw error;
  }

  return data;
}
