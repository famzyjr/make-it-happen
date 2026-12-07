
const API_BASE_URL = import.meta.env.VITE_API_URL;

export const TOKEN_KEY = "make-it-happen-token";

console.log("API URL:", API_BASE_URL);
export async function apiRequest(endpoint, options = {}) {
  const token = options.token ?? localStorage.getItem(TOKEN_KEY);

  const headers = {
    ...options.headers,
  };

  if (options.body) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  // Logout returns 204, which has no response body.
  if (response.status === 204) {
    if (!response.ok) {
      throw new Error("Request failed.");
    }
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
