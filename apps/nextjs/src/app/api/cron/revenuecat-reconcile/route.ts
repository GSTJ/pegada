import type { NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@pegada/api/shared/cron-auth";
import { RevenueCatReconcileService } from "@pegada/api/services/revenuecat-reconcile-service";

/**
 * Up to 200 RevenueCat calls, five at a time. Each has an 8 second ceiling, so
 * the worst case is well under this and a normal run takes a few seconds.
 */
export const maxDuration = 120;

/**
 * Vercel Cron hits this once a day (see `crons` in vercel.json). It repairs
 * subscribers whose RENEWAL webhook never landed, by asking RevenueCat about
 * everyone whose paid-through date is within three days of now. It does
 * nothing without `REVENUECAT_SECRET_API_KEY`.
 */
export const GET = async (request: NextRequest) => {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"))) {
    return new Response(null, { status: 401 });
  }

  const summary = await RevenueCatReconcileService.run();

  return Response.json(summary);
};
