
import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

const ScheduleContext = createContext(null);

const STORAGE_KEY = "make-it-happen-schedule";

function createId() {
  return crypto.randomUUID();
}

export function ScheduleProvider({ children }) {
  const [scheduleBlocks, setScheduleBlocks] = useState(() => {
    try {
      const savedSchedule = localStorage.getItem(STORAGE_KEY);
      return savedSchedule ? JSON.parse(savedSchedule) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(scheduleBlocks)
      );
    } catch (error) {
      console.error("Unable to save schedule:", error);
    }
  }, [scheduleBlocks]);

  // Add one scheduled activity
  function addScheduleBlock(block) {
    const newBlock = {
      ...block,
      id: createId(),
      createdAt: new Date().toISOString(),
    };

    setScheduleBlocks((current) => [newBlock, ...current]);

    return newBlock;
  }

  // Add multiple activities after AI schedule approval
  function addScheduleBlocks(blocks) {
    const newBlocks = blocks.map((block) => ({
      ...block,
      id: createId(),
      createdAt: new Date().toISOString(),
    }));

    setScheduleBlocks((current) => [
      ...newBlocks,
      ...current,
    ]);

    return newBlocks;
  }

  // Edit a scheduled activity
  function updateScheduleBlock(id, updates) {
    setScheduleBlocks((current) =>
      current.map((block) =>
        block.id === id
          ? { ...block, ...updates }
          : block
      )
    );
  }

  // Remove a scheduled activity
  function deleteScheduleBlock(id) {
    setScheduleBlocks((current) =>
      current.filter((block) => block.id !== id)
    );
  }

  // Remove all scheduled activities
  function clearSchedule() {
    setScheduleBlocks([]);
  }

  return (
    <ScheduleContext.Provider
      value={{
        scheduleBlocks,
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
