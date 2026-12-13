
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

import { useAuth } from "./AuthContext";

import {
  getSchedules,
  createSchedule,
  approveScheduleProposal,
  updateSchedule,
  deleteSchedule,
  deleteAllSchedules,
} from "../services/scheduleService";

const ScheduleContext = createContext(null);

function getCacheKey(userId) {
  return `make-it-happen-schedules-${userId}`;
}

function readScheduleCache(userId) {
  if (!userId) return [];

  try {
    const cached = localStorage.getItem(getCacheKey(userId));
    return cached ? JSON.parse(cached) : [];
  } catch (error) {
    console.error("Unable to read schedule cache:", error);
    return [];
  }
}

function saveScheduleCache(userId, schedules) {
  if (!userId) return;

  try {
    localStorage.setItem(
      getCacheKey(userId),
      JSON.stringify(schedules)
    );
  } catch (error) {
    console.error("Unable to save schedule cache:", error);
  }
}

export function ScheduleProvider({ children }) {
  const { user, isAuthenticated, isLoading: isAuthLoading } = useAuth();

  const userId = user?.id;

  const [scheduleBlocks, setScheduleBlocks] = useState([]);
  const [isLoadingSchedules, setIsLoadingSchedules] = useState(true);
  const [scheduleError, setScheduleError] = useState("");

  // Restore cached schedules, then synchronise with PostgreSQL.
  const refreshSchedules = useCallback(async () => {
    if (isAuthLoading) return null;

    if (!isAuthenticated || !userId) {
      setScheduleBlocks([]);
      setIsLoadingSchedules(false);
      setScheduleError("");
      return [];
    }

    // Display cached schedules immediately.
    const cachedSchedules = readScheduleCache(userId);
    setScheduleBlocks(cachedSchedules);

    setIsLoadingSchedules(true);
    setScheduleError("");

    try {
      const schedules = await getSchedules();

      // Update the UI and local cache with the latest server data.
      setScheduleBlocks(schedules);
      saveScheduleCache(userId, schedules);

      return schedules;
    } catch (error) {
      // Keep cached schedules visible if the server is unavailable.
      setScheduleError(
        error.message || "Unable to synchronise your schedule."
      );

      return null;
    } finally {
      setIsLoadingSchedules(false);
    }
  }, [isAuthLoading, isAuthenticated, userId]);

  useEffect(() => {
    if (isAuthLoading) {
      setIsLoadingSchedules(true);
      return;
    }

    if (!isAuthenticated || !userId) {
      setScheduleBlocks([]);
      setIsLoadingSchedules(false);
      setScheduleError("");
      return;
    }

    refreshSchedules();
  }, [isAuthLoading, isAuthenticated, userId, refreshSchedules]);

  // Create one manually scheduled activity.
  async function addScheduleBlock(block) {
    setScheduleError("");

    try {
      const newBlock = await createSchedule(block);

      setScheduleBlocks((current) => {
        const updated = [...current, newBlock];
        saveScheduleCache(userId, updated);
        return updated;
      });

      return newBlock;
    } catch (error) {
      setScheduleError(
        error.message || "Unable to save this event."
      );
      return null;
    }
  }

  // Save an approved AI-generated proposal.
  async function addScheduleBlocks(blocks) {
    setScheduleError("");

    try {
      const newBlocks = await approveScheduleProposal(blocks);

      setScheduleBlocks((current) => {
        const updated = [...current, ...newBlocks];
        saveScheduleCache(userId, updated);
        return updated;
      });

      return newBlocks;
    } catch (error) {
      setScheduleError(
        error.message || "Unable to approve this schedule."
      );
      return null;
    }
  }

  // Update an existing calendar event.
  async function updateScheduleBlock(id, updates) {
    setScheduleError("");

    try {
      const updatedBlock = await updateSchedule(id, updates);

      setScheduleBlocks((current) => {
        const updated = current.map((block) =>
          block.id === id ? updatedBlock : block
        );

        saveScheduleCache(userId, updated);
        return updated;
      });

      return updatedBlock;
    } catch (error) {
      setScheduleError(
        error.message || "Unable to update this event."
      );
      return null;
    }
  }

  // Delete one calendar event.
  async function deleteScheduleBlock(id) {
    setScheduleError("");

    try {
      await deleteSchedule(id);

      setScheduleBlocks((current) => {
        const updated = current.filter(
          (block) => block.id !== id
        );

        saveScheduleCache(userId, updated);
        return updated;
      });

      return true;
    } catch (error) {
      setScheduleError(
        error.message || "Unable to delete this event."
      );
      return false;
    }
  }

  // Delete all calendar events for the signed-in user.
  async function clearSchedule() {
    setScheduleError("");

    try {
      await deleteAllSchedules();

      setScheduleBlocks([]);
      saveScheduleCache(userId, []);

      return true;
    } catch (error) {
      setScheduleError(
        error.message || "Unable to clear your schedule."
      );
      return false;
    }
  }

  function clearScheduleError() {
    setScheduleError("");
  }

  return (
    <ScheduleContext.Provider
      value={{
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
      }}
    >
      {children}
    </ScheduleContext.Provider>
  );
}

export function useSchedule() {
  const context = useContext(ScheduleContext);

  if (!context) {
    throw new Error(
      "useSchedule must be used inside ScheduleProvider"
    );
  }

  return context;
}
