import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { useAuth } from "./AuthContext";
import {
  approveScheduleProposal,
  createSchedule,
  deleteAllSchedules,
  deleteSchedule,
  getSchedules,
  updateSchedule,
} from "../services/scheduleService";
import { SessionChangedError } from "../services/api";
import { isSessionCurrent } from "../services/sessionUtils";

const ScheduleContext = createContext(null);

function combinedSignal(session, signal) {
  if (!signal) return session.signal;
  if (signal === session.signal) return signal;
  return AbortSignal.any([session.signal, signal]);
}

export function ScheduleProvider({ children }) {
  const { session } = useAuth();
  const [scheduleBlocks, setScheduleBlocks] = useState([]);
  const [isLoadingSchedules, setIsLoadingSchedules] = useState(true);
  const [scheduleError, setScheduleError] = useState("");
  const requestVersion = useRef(0);
  const mutationVersion = useRef(0);

  const refreshSchedules = useCallback(async (signal) => {
    const requestSession = session;
    const version = ++requestVersion.current;

    if (!isSessionCurrent(requestSession)) return null;

    setIsLoadingSchedules(true);
    setScheduleError("");

    const isCurrentRequest = () =>
      requestVersion.current === version && isSessionCurrent(requestSession);

    try {
      const requestSignal = combinedSignal(requestSession, signal);
      let schedules;
      let readVersion;
      // A read started before a successful write may contain an older snapshot.
      do {
        readVersion = mutationVersion.current;
        schedules = await getSchedules(requestSession, requestSignal);
        if (!isCurrentRequest()) return null;
      } while (readVersion !== mutationVersion.current);
      setScheduleBlocks(schedules);
      return schedules;
    } catch (error) {
      if (isCurrentRequest()) {
        setScheduleError(error.message || "Unable to load your schedule.");
      }
      return null;
    } finally {
      if (isCurrentRequest()) setIsLoadingSchedules(false);
    }
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (active) void refreshSchedules(controller.signal);
    });

    return () => {
      active = false;
      requestVersion.current += 1;
      controller.abort();
    };
  }, [refreshSchedules]);

  function requireCurrentSession() {
    if (!isSessionCurrent(session)) throw new SessionChangedError();
    return session;
  }

  async function runMutation(request, apply, fallbackMessage, options) {
    const requestSession = requireCurrentSession();
    if (!options?.throwOnError) setScheduleError("");

    try {
      const result = await request(requestSession);
      if (!isSessionCurrent(requestSession)) return { ok: false, value: null };
      mutationVersion.current += 1;
      apply(result);
      return { ok: true, value: result };
    } catch (error) {
      if (!isSessionCurrent(requestSession)) return { ok: false, value: null };
      if (options?.throwOnError) throw error;
      setScheduleError(error.message || fallbackMessage);
      return { ok: false, value: null };
    }
  }

  function addScheduleBlock(block, options) {
    return runMutation(
      (requestSession) => createSchedule(block, requestSession),
      (created) => setScheduleBlocks((current) => [...current.filter((block) => block.id !== created.id), created]),
      "Unable to save this event.",
      options
    ).then((result) => result.ok ? result.value : null);
  }

  function addScheduleBlocks(blocks, options) {
    return runMutation(
      (requestSession) => approveScheduleProposal(blocks, requestSession),
      (created) => {
        const ids = new Set(created.map((block) => block.id));
        setScheduleBlocks((current) => [...current.filter((block) => !ids.has(block.id)), ...created]);
      },
      "Unable to approve this schedule.",
      options
    ).then((result) => result.ok ? result.value : null);
  }

  function updateScheduleBlock(id, updates, options) {
    return runMutation(
      (requestSession) => updateSchedule(id, updates, requestSession),
      (updated) =>
        setScheduleBlocks((current) =>
          current.map((block) => (block.id === id ? updated : block))
        ),
      "Unable to update this event.",
      options
    ).then((result) => result.ok ? result.value : null);
  }

  async function deleteScheduleBlock(id, options) {
    const result = await runMutation(
      (requestSession) => deleteSchedule(id, requestSession),
      () => setScheduleBlocks((current) => current.filter((block) => block.id !== id)),
      "Unable to delete this event.",
      options
    );

    return result.ok;
  }

  async function clearSchedule() {
    const result = await runMutation(
      (requestSession) => deleteAllSchedules(requestSession),
      () => setScheduleBlocks([]),
      "Unable to clear your schedule."
    );

    return result.ok;
  }

  function clearScheduleError() {
    if (isSessionCurrent(session)) setScheduleError("");
  }

  const value = {
    scheduleBlocks,
    isLoadingSchedules,
    scheduleError,
    refreshSchedules,
    clearScheduleError,
    addScheduleBlock,
    addScheduleBlocks,
    updateScheduleBlock,
    deleteScheduleBlock,
    clearSchedule,
  };

  return (
    <ScheduleContext.Provider value={value}>{children}</ScheduleContext.Provider>
  );
}

export function useSchedule() {
  const context = useContext(ScheduleContext);

  if (!context) {
    throw new Error("useSchedule must be used inside ScheduleProvider");
  }

  return context;
}
