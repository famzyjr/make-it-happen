export function getTaskDueDate(task) {
  return task?.dueDate ?? task?.due_date ?? "";
}

export function isTaskCompleted(task) {
  return task?.status === "Completed";
}

export function getSubtasks(task) {
  return Array.isArray(task?.subtasks) ? task.subtasks : [];
}

export function isSubtaskCompleted(subtask) {
  if (!subtask) return false;
  if (typeof subtask.completed === "boolean") return subtask.completed;
  return (subtask.completed_at ?? subtask.completedAt ?? null) !== null;
}

export function computeProgress(tasks) {
  const list = Array.isArray(tasks) ? tasks : [];
  let completedTasks = 0;
  let totalSubtasks = 0;
  let completedSubtasks = 0;

  for (const task of list) {
    if (isTaskCompleted(task)) completedTasks += 1;
    for (const subtask of getSubtasks(task)) {
      totalSubtasks += 1;
      if (isSubtaskCompleted(subtask)) completedSubtasks += 1;
    }
  }

  return {
    totalTasks: list.length,
    completedTasks,
    openTasks: list.length - completedTasks,
    totalSubtasks,
    completedSubtasks,
    openSubtasks: totalSubtasks - completedSubtasks,
  };
}

function addDays(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

export function describeDueDate(dueDate, today) {
  if (dueDate < today) return { relation: "overdue", label: "Overdue" };
  if (dueDate === today) return { relation: "today", label: "Due today" };
  if (dueDate === addDays(today, 1)) return { relation: "tomorrow", label: "Due tomorrow" };
  const formatted = new Date(`${dueDate}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return { relation: "upcoming", label: `Due ${formatted}` };
}

export function getUpcomingDeadlines(tasks, today, limit = 5) {
  const list = Array.isArray(tasks) ? tasks : [];
  return list
    .filter((task) => !isTaskCompleted(task) && getTaskDueDate(task))
    .map((task) => {
      const dueDate = getTaskDueDate(task);
      return { task, dueDate, ...describeDueDate(dueDate, today) };
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, limit);
}

export function getTodaysBlocks(blocks, today) {
  const list = Array.isArray(blocks) ? blocks : [];
  return list
    .filter((block) => block?.date === today)
    .sort((a, b) => String(a.startTime ?? "").localeCompare(String(b.startTime ?? "")));
}

export function resolveBlockTitle(block, tasks) {
  const taskId = block?.taskId ?? block?.task_id ?? null;
  if (taskId && Array.isArray(tasks)) {
    const linked = tasks.find((task) => task?.id === taskId);
    if (linked?.title) return { title: linked.title, taskId };
  }
  return { title: block?.title ?? "", taskId: null };
}

export function formatEstimate(minutes) {
  if (minutes === "" || minutes == null) return "";
  const total = Number(minutes);
  if (!Number.isFinite(total) || total <= 0) return "";
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const remainder = total % 60;
  if (remainder === 0) return `${hours} h`;
  return `${hours} h ${remainder} min`;
}
