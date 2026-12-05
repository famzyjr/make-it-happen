import { createContext, useContext } from "react";

export const ScheduleContext = createContext(null);

export function useSchedule() {
  const context = useContext(ScheduleContext);

  if (!context) {
    throw new Error(
      "useSchedule must be used inside ScheduleProvider"
    );
  }

  return context;
}
