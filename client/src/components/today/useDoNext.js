import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "../../context/AuthContext";
import { apiRequest } from "../../services/api";
import { isSessionCurrent } from "../../services/sessionUtils";
import { resolveUserTimezone } from "./timezone";

function combinedSignal(session, signal) {
  if (!signal) return session.signal;
  if (signal === session.signal) return signal;
  return AbortSignal.any([session.signal, signal]);
}

function mapDoNextItem(item) {
  return {
    taskId: item.task_id,
    title: item.title,
    reason: item.reason,
    nextSubtask: item.next_subtask
      ? {
          id: item.next_subtask.id,
          title: item.next_subtask.title,
          estimatedMinutes: item.next_subtask.estimated_minutes ?? null,
        }
      : null,
  };
}

export function useDoNext() {
  const { session } = useAuth();
  const [timezone] = useState(resolveUserTimezone);
  const [items, setItems] = useState([]);
  const [isLoadingDoNext, setIsLoadingDoNext] = useState(true);
  const [doNextError, setDoNextError] = useState("");
  const requestVersion = useRef(0);

  const refreshDoNext = useCallback(async (signal) => {
    const requestSession = session;
    const version = ++requestVersion.current;

    if (!isSessionCurrent(requestSession)) return null;

    setItems([]);
    setDoNextError("");
    setIsLoadingDoNext(true);

    const isCurrentRequest = () =>
      requestVersion.current === version && isSessionCurrent(requestSession);

    try {
      const response = await apiRequest(
        `/api/tasks/do-next?timezone=${encodeURIComponent(timezone)}`,
        { session: requestSession, signal: combinedSignal(requestSession, signal) }
      );

      if (!isCurrentRequest()) return null;
      // Preserve the server ranking order; never re-sort client-side.
      const ranked = (response?.items ?? []).map(mapDoNextItem);
      setItems(ranked);
      return ranked;
    } catch (error) {
      if (!isCurrentRequest() || error?.name === "AbortError") return null;
      setDoNextError(error.message || "Unable to load recommendations.");
      return null;
    } finally {
      if (isCurrentRequest()) setIsLoadingDoNext(false);
    }
  }, [session, timezone]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (active) void refreshDoNext(controller.signal);
    });

    return () => {
      active = false;
      requestVersion.current += 1;
      controller.abort();
    };
  }, [refreshDoNext]);

  return { items, isLoadingDoNext, doNextError, refreshDoNext, timezone };
}
