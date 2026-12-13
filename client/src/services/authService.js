import { apiRequest } from "./api";

export function registerUser(userData, signal) {
  return apiRequest("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(userData),
    signal,
  });
}

export function loginUser(credentials, signal) {
  return apiRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(credentials),
    signal,
  });
}

export function getCurrentUser(token, signal) {
  return apiRequest("/api/auth/me", {
    method: "GET",
    token,
    signal,
  });
}

export function logoutUser(token) {
  return apiRequest("/api/auth/logout", {
    method: "POST",
    token,
  });
}
