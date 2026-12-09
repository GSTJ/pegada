import prisma from "@pegada/database";
import { PlanType } from "@prisma/client";

import { sendError } from "../errors/errors";
import { config } from "../shared/config";
import { PREMIUM_GRACE_MS } from "./effective-plan";
import PaymentService from "./payment-service";

/** The most users one run asks RevenueCat about. */
export const RECONCILE_BATCH_LIMIT = 200;

/** How many RevenueCat calls are in flight at once. */
const RECONCILE_CONCURRENCY = 5;

export type ReconcileSummary = {
  /** `false` when there is no RevenueCat key and nothing was done. */
  configured: boolean;
  /** PREMIUM users near their paid-through date. */
  candidates: number;
  synced: number;
  failed: number;
};

/**
 * The daily safety net for a lost RENEWAL webhook.
 *
 * `getEffectivePlan` reads a PREMIUM row as FREE three days after
 * `premiumUntil`, so a payer whose RENEWAL never arrived is demoted exactly
 * when their paid-through date goes stale. This asks RevenueCat about everyone
 * who is PREMIUM and within three days either side of that date, and the sync
 * moves `premiumUntil` forward for the ones still paying. It only upgrades:
 * those who really lapsed are left to EXPIRATION and `getEffectivePlan`.
 *
 * Capped per run so a bad day cannot turn into thousands of API calls, and a
 * no-op without `REVENUECAT_SECRET_API_KEY`.
 */
export const RevenueCatReconcileService = {
  async run(now: Date = new Date()): Promise<ReconcileSummary> {
    if (!config.REVENUECAT_SECRET_API_KEY) {
      return { configured: false, candidates: 0, synced: 0, failed: 0 };
    }

    const users = await prisma.user.findMany({
      where: {
        plan: PlanType.PREMIUM,
        deletedAt: null,
        premiumUntil: {
          gte: new Date(now.getTime() - PREMIUM_GRACE_MS),
          lte: new Date(now.getTime() + PREMIUM_GRACE_MS),
        },
      },
      select: { id: true },
      // The ones closest to being demoted go first when the cap bites.
      orderBy: { premiumUntil: "asc" },
      take: RECONCILE_BATCH_LIMIT,
    });

    const paymentService = new PaymentService();
    let synced = 0;
    let failed = 0;

    for (let i = 0; i < users.length; i += RECONCILE_CONCURRENCY) {
      const chunk = users.slice(i, i + RECONCILE_CONCURRENCY);

      // Chunks are sequential on purpose: it is what keeps this to
      // `RECONCILE_CONCURRENCY` calls at a time.
      // oxlint-disable-next-line no-await-in-loop -- Bounded concurrency.
      const results = await Promise.allSettled(
        chunk.map(({ id }) => paymentService.syncFromRevenueCat(id)),
      );

      for (const [index, result] of results.entries()) {
        if (result.status === "fulfilled") {
          synced += 1;
        } else {
          failed += 1;
          sendError(result.reason, {
            scope: "revenuecat-reconcile",
            userId: chunk[index]?.id,
          });
        }
      }
    }

    return { configured: true, candidates: users.length, synced, failed };
  },
};
