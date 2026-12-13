
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

import {
  getSchedules,
  createSchedule,
  approveScheduleProposal,
  updateSchedule,
  deleteSchedule,
  deleteAllSchedules,
} from "../services/scheduleService";

const ScheduleContext = createContext(null);

export function ScheduleProvider({ children }) {
  const [scheduleBlocks, setScheduleBlocks] = useState([]);
  const [isLoadingSchedules, setIsLoadingSchedules] = useState(true);
  const [scheduleError, setScheduleError] = useState("");

  const refreshSchedules = useCallback(async () => {
    setIsLoadingSchedules(true);
    setScheduleError("");

    try {
      const schedules = await getSchedules();
      setScheduleBlocks(schedules);
      return schedules;
    } catch (error) {
      setScheduleError(error.message || "Unable to load your schedule.");
      return null;
    } finally {
      setIsLoadingSchedules(false);
    }
  }, []);

  useEffect(() => {
    refreshSchedules();
  }, [refreshSchedules]);

  // Create one manually scheduled activity.
  async function addScheduleBlock(block) {
    setScheduleError("");

    try {
      const newBlock = await createSchedule(block);

      setScheduleBlocks((current) => [
        newBlock,
        ...current,
      ]);

      return newBlock;
    } catch (error) {
      setScheduleError(error.message || "Unable to save this event.");
      return null;
    }
  }

  // Save an entire AI-generated proposal.
  async function addScheduleBlocks(blocks) {
    setScheduleError("");

    try {
      const newBlocks = await approveScheduleProposal(blocks);

      setScheduleBlocks((current) => [
        ...newBlocks,
        ...current,
      ]);

      return newBlocks;
    } catch (error) {
      setScheduleError(error.message || "Unable to approve this schedule.");
      return null;
    }
  }

  // Update an existing calendar event.
  async function updateScheduleBlock(id, updates) {
    setScheduleError("");

    try {
      const updatedBlock = await updateSchedule(id, updates);

      setScheduleBlocks((current) =>
        current.map((block) =>
          block.id === id ? updatedBlock : block
        )
      );

      return updatedBlock;
    } catch (error) {
      setScheduleError(error.message || "Unable to update this event.");
      return null;
    }
  }

  // Delete one calendar event.
  async function deleteScheduleBlock(id) {
    setScheduleError("");

    try {
      await deleteSchedule(id);

      setScheduleBlocks((current) =>
        current.filter((block) => block.id !== id)
      );

      return true;
    } catch (error) {
      setScheduleError(error.message || "Unable to delete this event.");
      return false;
    }
  }

  // Delete all calendar events for the signed-in user.
  async function clearSchedule() {
    setScheduleError("");

    try {
      await deleteAllSchedules();
      setScheduleBlocks([]);
      return true;
    } catch (error) {
      setScheduleError(error.message || "Unable to clear your schedule.");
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
