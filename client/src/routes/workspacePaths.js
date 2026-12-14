import { matchPath } from "react-router-dom";

export const DEFAULT_WORKSPACE_PATH = "/today";

const returnPaths = ["/today", "/tasks", "/tasks/:id", "/capture", "/calendar", "/dashboard", "/settings"];

export function workspaceReturnPath(from) {
  if (typeof from?.pathname !== "string" ||
      !returnPaths.some((pattern) => matchPath(pattern, from.pathname))) {
    return DEFAULT_WORKSPACE_PATH;
  }

  return { pathname: from.pathname, search: from.search, hash: from.hash };
}
