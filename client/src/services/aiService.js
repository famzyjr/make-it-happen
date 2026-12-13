
import { apiRequest } from "./api";

/**
 * Generate a schedule proposal using the authenticated user's
 * tasks, calendar commitments, and planning goal.
 */
export async function generateScheduleProposal({
  goal,
  planningDays = 5,
}) {
  const timezone =
    Intl.DateTimeFormat().resolvedOptions().timeZone;

  return apiRequest("/api/schedules/plan", {
    method: "POST",
    body: JSON.stringify({
      goal,
      timezone,
      planning_days: planningDays,
    }),
  });
}
