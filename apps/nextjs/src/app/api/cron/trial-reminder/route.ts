import type { NextRequest } from "next/server";

import { TrialReminderService } from "@pegada/api/services/trial-reminder-service";
import { isAuthorizedCronRequest } from "@pegada/api/shared/cron-auth";

/**
 * One database write and one queue publish per reminder, in sequence. A run
 * only looks at trials ending inside a 24 hour window, so even a large cohort
 * is far inside the default budget.
 */
export const maxDuration = 60;

/**
 * Vercel Cron hits this every hour (see `crons` in vercel.json). A trial is
 * inside the reminder window for 24 hours, so the runs that see it include
 * daytime hours for the user, and the service only claims and sends in those.
 * Its claim is what makes only one run send.
 *
 * Dormant until the store has a free trial: no TRIAL purchase events means no
 * candidates, so the run returns zeros and sends nothing.
 */
export const GET = async (request: NextRequest) => {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"))) {
    return new Response(null, { status: 401 });
  }

  const summary = await TrialReminderService.run();

  return Response.json(summary);
};
