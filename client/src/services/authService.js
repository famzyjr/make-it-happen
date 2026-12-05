const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function getErrorMessage(data) {
  const detail = data?.detail;

  if (typeof detail === "string") {
    return detail;
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const firstError = detail[0];

    if (typeof firstError?.msg === "string") {
      return firstError.msg.replace(/^Value error,\s*/, "");
    }
  }

  return null;
}

async function request(path, { method = "GET", body, token } = {}) {
  const headers = { Accept: "application/json" };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "Unable to reach the server. Check that the API is running and try again."
    );
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      getErrorMessage(data) ||
        "Something went wrong. Please try again.",
      response.status
    );
  }

  return data;
}

export const authService = {
  register({ name, email, password }) {
    return request("/api/auth/register", {
      method: "POST",
      body: { name, email, password },
    });
  },

  login({ email, password }) {
    return request("/api/auth/login", {
      method: "POST",
      body: { email, password },
    });
  },

  me(token) {
    return request("/api/auth/me", { token });
  },

  logout(token) {
    return request("/api/auth/logout", {
      method: "POST",
      token,
    });
  },
};

export { API_BASE_URL };
