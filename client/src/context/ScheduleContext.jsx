
import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

// 1. Create the context
const ScheduleContext = createContext(null);

const STORAGE_KEY = "make-it-happen-schedule";

function createId() {
  return crypto.randomUUID();
}

// 2. Create the provider
export function ScheduleProvider({ children }) {
  const [scheduleBlocks, setScheduleBlocks] = useState(() => {
    try {
      const savedSchedule = localStorage.getItem(STORAGE_KEY);

      return savedSchedule ? JSON.parse(savedSchedule) : [];
    } catch {
      return [];
    }
  });

  // Save schedule changes to localStorage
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

  // Add one schedule block
  function addScheduleBlock(block) {
    const newBlock = {
      ...block,
      id: createId(),
      createdAt: new Date().toISOString(),
    };

    setScheduleBlocks((current) => [newBlock, ...current]);

    return newBlock;
  }

  // Add multiple schedule blocks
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

  // Update an existing schedule block
  function updateScheduleBlock(id, updates) {
    setScheduleBlocks((current) =>
      current.map((block) =>
        block.id === id
          ? { ...block, ...updates }
          : block
      )
    );
  }

  // Delete a schedule block
  function deleteScheduleBlock(id) {
    setScheduleBlocks((current) =>
      current.filter((block) => block.id !== id)
    );
  }

  // Clear the schedule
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

// 3. Custom hook
export function useSchedule() {
  const context = useContext(ScheduleContext);

  if (!context) {
    throw new Error(
      "useSchedule must be used inside ScheduleProvider"
    );
  }

  return context;
}
