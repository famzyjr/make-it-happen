
const DEFAULT_WORKING_HOURS = {
  start: "09:00",
  end: "17:00",
};

function getDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function timeToMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(
    remainingMinutes
  ).padStart(2, "0")}`;
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function overlaps(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

function createActivities(prompt, tasks) {
  const normalizedPrompt = prompt.toLowerCase();

  // Reuse existing unfinished tasks when the request matches them.
  const matchingTasks = tasks.filter((task) => {
    if (task.status === "Completed") return false;

    const title = (task.title || "").toLowerCase();
    const description = (task.description || "").toLowerCase();

    const words = normalizedPrompt
      .split(/\s+/)
      .filter((word) => word.length > 3);

    return words.some(
      (word) => title.includes(word) || description.includes(word)
    );
  });

  if (matchingTasks.length > 0) {
    return matchingTasks.slice(0, 4).map((task) => ({
      existingTask: task,
      title: task.title,
      description: task.description || "Work on this task.",
      durationMinutes: 60,
      priority: task.priority || "Medium",
    }));
  }

  // Create a simple proposed breakdown from the user's goal.
  let activities;

  if (
    normalizedPrompt.includes("study") ||
    normalizedPrompt.includes("exam") ||
    normalizedPrompt.includes("bch") ||
    normalizedPrompt.includes("course")
  ) {
    activities = [
      {
        title: "Review learning materials",
        description: "Read through your notes and learning materials.",
        durationMinutes: 60,
        priority: "High",
      },
      {
        title: "Focused study session",
        description: "Study the most important topics without distractions.",
        durationMinutes: 90,
        priority: "High",
      },
      {
        title: "Practice and self-test",
        description: "Answer practice questions and review difficult areas.",
        durationMinutes: 60,
        priority: "Medium",
      },
      {
        title: "Review what you learned",
        description: "Summarise key points and identify gaps.",
        durationMinutes: 45,
        priority: "Medium",
      },
    ];
  } else if (
    normalizedPrompt.includes("project") ||
    normalizedPrompt.includes("website") ||
    normalizedPrompt.includes("app") ||
    normalizedPrompt.includes("build")
  ) {
    activities = [
      {
        title: "Break down project requirements",
        description: "Identify the work required and define the next steps.",
        durationMinutes: 45,
        priority: "High",
      },
      {
        title: "Focused project work",
        description: "Work on the most important project deliverable.",
        durationMinutes: 90,
        priority: "High",
      },
      {
        title: "Review project progress",
        description: "Check completed work and identify outstanding issues.",
        durationMinutes: 60,
        priority: "Medium",
      },
    ];
  } else {
    activities = [
      {
        title: "Plan your next steps",
        description: `Break down your goal: ${prompt}`,
        durationMinutes: 45,
        priority: "High",
      },
      {
        title: "Focused work session",
        description: "Make meaningful progress on your goal.",
        durationMinutes: 90,
        priority: "High",
      },
      {
        title: "Review your progress",
        description: "Review what you accomplished and plan the next action.",
        durationMinutes: 45,
        priority: "Medium",
      },
    ];
  }

  return activities.map((activity) => ({
    ...activity,
    existingTask: null,
  }));
}

function findAvailableSlot({
  date,
  durationMinutes,
  scheduleBlocks,
  workingHours,
}) {
  const dateKey = getDateKey(date);
  const workingStart = timeToMinutes(workingHours.start);
  const workingEnd = timeToMinutes(workingHours.end);

  const dayBlocks = scheduleBlocks
    .filter((block) => block.date === dateKey)
    .map((block) => ({
      start: timeToMinutes(block.startTime),
      end: timeToMinutes(block.endTime),
    }))
    .sort((a, b) => a.start - b.start);

  // Start at 09:00 and use 15-minute intervals.
  for (
    let start = workingStart;
    start + durationMinutes <= workingEnd;
    start += 15
  ) {
    const end = start + durationMinutes;

    const hasConflict = dayBlocks.some((block) =>
      overlaps(start, end, block.start, block.end)
    );

    if (!hasConflict) {
      return {
        startTime: minutesToTime(start),
        endTime: minutesToTime(end),
      };
    }
  }

  return null;
}

export function generateScheduleProposal({
  prompt,
  tasks = [],
  scheduleBlocks = [],
  startDate = new Date(),
  workingHours = DEFAULT_WORKING_HOURS,
}) {
  if (!prompt || !prompt.trim()) {
    throw new Error("Please describe what you want to organise.");
  }

  const activities = createActivities(prompt.trim(), tasks);
  const proposal = [];
  const unavailableActivities = [];

  // Work across the next seven days.
  for (const activity of activities) {
    let assignedSlot = null;
    let assignedDate = null;

    for (let day = 0; day < 7; day += 1) {
      const candidateDate = addDays(startDate, day);

      // Skip Sunday.
      if (candidateDate.getDay() === 0) continue;

      const slot = findAvailableSlot({
        date: candidateDate,
        durationMinutes: activity.durationMinutes,
        scheduleBlocks: [
          ...scheduleBlocks,
          ...proposal.map((item) => item.block),
        ],
        workingHours,
      });

      if (slot) {
        assignedSlot = slot;
        assignedDate = candidateDate;
        break;
      }
    }

    if (!assignedSlot) {
      unavailableActivities.push(activity);
      continue;
    }

    proposal.push({
      id: crypto.randomUUID(),
      task: activity.existingTask
        ? null
        : {
            title: activity.title,
            description: activity.description,
            priority: activity.priority,
            estimatedDuration: activity.durationMinutes,
          },
      existingTask: activity.existingTask,
      block: {
        title: activity.title,
        date: getDateKey(assignedDate),
        startTime: assignedSlot.startTime,
        endTime: assignedSlot.endTime,
        durationMinutes: activity.durationMinutes,
        priority: activity.priority,
        status: "Scheduled",
      },
      selected: true,
    });
  }

  return {
    proposal,
    unavailableActivities,
    generatedAt: new Date().toISOString(),
  };
}
