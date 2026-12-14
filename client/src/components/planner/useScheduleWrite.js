import { useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useSchedule } from "../../context/ScheduleContext";
import { useTasks } from "../../context/TaskContext";
import { isSessionCurrent } from "../../services/sessionUtils";

const errorOptions = { throwOnError: true };

function sameValues(block, fields) {
  return Object.entries(fields).every(([key, value]) => block[key] === value);
}

function conflictMessage(details, kind) {
  const intervals = [...new Set(details?.conflicts?.map(
    (item) => `${item.date}, ${item.start_time}–${item.end_time}`
  ))];
  const times = intervals.length ? ` Conflicting times include ${intervals.slice(0, 4).join(" · ")}.` : "";
  const action = kind === "batch"
    ? "Adjust the start or end time, or deselect an overlapping suggestion."
    : "Choose a different start or end time.";
  return `Some intervals overlap.${times} ${action} Adjacent blocks can share an end and start time.`;
}

function verifyWrite(operation, baseline, canonical) {
  const { kind, id, fields, items } = operation;
  if (kind === "delete") return { confirmed: !canonical.some((block) => block.id === id) };
  if (kind === "patch") {
    return { confirmed: canonical.some((block) => block.id === id && sameValues(block, fields)) };
  }

  const source = kind === "batch" ? "AI" : "Manual";
  const available = new Map(canonical.filter((block) => !baseline.has(block.id))
    .map((block) => [block.id, block]));
  const matched = (items ?? [fields]).flatMap((item) => {
    const match = [...available.values()].find((block) =>
      sameValues(block, { taskId: null, ...item, source })
    );
    if (!match) return [];
    available.delete(match.id);
    return [match];
  });
  return { confirmed: matched.length === (items?.length ?? 1), matched };
}

export function useScheduleWrite() {
  const { session } = useAuth();
  const { refreshTasks } = useTasks();
  const {
    scheduleBlocks, refreshSchedules, addScheduleBlock, addScheduleBlocks,
    updateScheduleBlock, deleteScheduleBlock,
  } = useSchedule();
  const lock = useRef(false);
  const [uncertainWrite, setUncertainWrite] = useState(null);
  const matchedBlocks = useRef([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function reconcile(operation, baseline) {
    const canonical = await refreshSchedules();
    if (!isSessionCurrent(session)) return null;

    if (!canonical) {
      setError("The save could not be verified. Check your connection, then use Check calendar before trying again.");
      return null;
    }

    setUncertainWrite(null);
    const result = verifyWrite(operation, baseline, canonical);
    if (result.confirmed) return true;

    matchedBlocks.current = canonical.filter((block) =>
      [...matchedBlocks.current, ...(result.matched ?? [])].some((match) => match.id === block.id)
    );
    setError(result.matched?.length
      ? "Some submitted blocks already appear in the calendar. Deselect or change the matching intervals before approving again."
      : "The calendar was refreshed. The requested change could not be confirmed. Review your times and try again.");
    return false;
  }

  async function write(operation) {
    if (lock.current || !isSessionCurrent(session)) return null;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      if (uncertainWrite) {
        const previous = uncertainWrite;
        const confirmed = await reconcile(previous.operation, previous.baseline);
        return confirmed ? previous.operation : null;
      }

      const { kind, id, fields, items } = operation;
      const baseline = new Set(scheduleBlocks.map((block) => block.id));
      if (kind === "batch" && items.some((item) => matchedBlocks.current.some(
        (block) => block.date === item.date && block.startTime === item.startTime && block.endTime === item.endTime
      ))) {
        setError("A matching interval already appears in the calendar. Deselect it or choose a different time.");
        return null;
      }

      try {
        let result;
        switch (kind) {
          case "create": result = await addScheduleBlock(fields, errorOptions); break;
          case "patch": result = await updateScheduleBlock(id, fields, errorOptions); break;
          case "delete": result = await deleteScheduleBlock(id, errorOptions); break;
          case "batch": result = await addScheduleBlocks(items, errorOptions); break;
        }
        return isSessionCurrent(session) && result ? operation : null;
      } catch (failure) {
        if (!isSessionCurrent(session)) return null;
        if (!failure.status || failure.status >= 500 || failure.status === 408) {
          setUncertainWrite({ operation, baseline });
          return await reconcile(operation, baseline) ? operation : null;
        }
        if (failure.status === 409) {
          setError(conflictMessage(failure.details, kind));
        } else if (failure.details?.code === "invalid_task_reference") {
          setError("That task is no longer available. Choose a current task or save a standalone event.");
          void refreshTasks();
          void refreshSchedules();
        } else if (failure.status === 404) {
          setError("This block is no longer available. Close the editor and select a current block.");
          await refreshSchedules();
        } else {
          setError(failure.message || "The calendar change failed. Check your entries and try again.");
        }
        return null;
      }
    } finally {
      lock.current = false;
      if (isSessionCurrent(session)) setPending(false);
    }
  }

  return { pending, error, needsCheck: Boolean(uncertainWrite), write };
}
