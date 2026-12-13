import { apiRequest } from "./api";

export async function generateScheduleProposal(
  session,
  { goal, planningDays = 5 },
  signal
) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return apiRequest("/api/schedules/plan", {
    method: "POST",
    body: JSON.stringify({
      goal,
      timezone,
      planning_days: planningDays,
    }),
    session,
    signal,
  });
}
