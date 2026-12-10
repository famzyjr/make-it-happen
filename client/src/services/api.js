
const DEFAULT_API_BASE_URL = "http://localhost:8000";

// Use localhost only during local development.
// Production must have VITE_API_URL configured in Vercel.
const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? DEFAULT_API_BASE_URL : "")
).replace(/\/+$/, "");

export const TOKEN_KEY = "make-it-happen-token";

export async function apiRequest(endpoint, options = {}) {
  if (!API_BASE_URL) {
    throw new Error(
      "Backend API URL is not configured. Please contact the administrator."
    );
  }

  const token = options.token ?? localStorage.getItem(TOKEN_KEY);

  const headers = {
    ...options.headers,
  };

  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      "Unable to reach the server. Check your connection and try again."
    );
  }

  if (response.status === 204) {
    return null;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    let message = data?.detail || data?.message;

    if (Array.isArray(message)) {
      message = message.map((item) => item.msg).join(", ");
    }

    const error = new Error(
      message || `Request failed with status ${response.status}`
    );

    error.status = response.status;
    throw error;
  }

  return data;
}
