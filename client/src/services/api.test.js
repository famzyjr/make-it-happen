// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest, SessionChangedError, TOKEN_KEY } from "./api";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function response(status, payload = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: vi.fn().mockResolvedValue(payload),
  };
}

function makeSession(token) {
  const session = {
    token,
    signal: new AbortController().signal,
    isCurrent: () => localStorage.getItem(TOKEN_KEY) === token,
    onCredentialMismatch: vi.fn(),
    invalidateIfCurrent: vi.fn(),
  };
  return session;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiRequest credential ownership", () => {
  it("does not attach a localStorage token to requests without an explicit session", async () => {
    localStorage.setItem(TOKEN_KEY, "token-B");
    const fetchMock = vi.fn().mockResolvedValue(response(200, { ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiRequest("/public");

    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it("captures the initiating bearer token and rejects a response after replacement", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    const pending = deferred();
    const fetchMock = vi.fn().mockReturnValue(pending.promise);
    vi.stubGlobal("fetch", fetchMock);
    const session = makeSession("token-A");

    const request = apiRequest("/api/tasks", { session });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer token-A");

    localStorage.setItem(TOKEN_KEY, "token-B");
    pending.resolve(response(200, { items: [] }));

    await expect(request).rejects.toBeInstanceOf(SessionChangedError);
    expect(session.onCredentialMismatch).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][1].headers.Authorization).not.toBe("Bearer token-B");
  });

  it("does not dispatch with an obsolete credential if replacement preceded the request", async () => {
    localStorage.setItem(TOKEN_KEY, "token-B");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/api/schedules", { session: makeSession("token-A") }))
      .rejects.toBeInstanceOf(SessionChangedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not apply a delayed old-session 401 or invalidate the replacement session", async () => {
    localStorage.setItem(TOKEN_KEY, "token-A");
    const pending = deferred();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pending.promise));
    const session = makeSession("token-A");

    const request = apiRequest("/api/schedules", { session });
    localStorage.setItem(TOKEN_KEY, "token-B");
    pending.resolve(response(401, { detail: "expired" }));

    await expect(request).rejects.toBeInstanceOf(SessionChangedError);
    expect(session.invalidateIfCurrent).not.toHaveBeenCalled();
  });
});
