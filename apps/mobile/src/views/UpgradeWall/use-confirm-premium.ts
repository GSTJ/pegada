import type { PremiumConfirmationSource } from "@pegada/shared/analytics/events";

import { getTrcpContext } from "@/contexts/trcp-context";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";

/**
 * Local adapter over the server sync (`payment.syncFromRevenueCat`). The
 * activation hook that will own this (`hooks/use-premium-activation.ts`) lives
 * on another branch, and the integration step swaps this file for it.
 */

export const CONFIRM_ATTEMPTS = 5;
export const CONFIRM_INTERVAL_MS = 1500;

type Sleep = (ms: number) => Promise<void>;

const sleep: Sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

type ConfirmDeps = {
  /** Asks the server to read the subscriber from RevenueCat and update the plan. */
  sync: () => Promise<{ plan: string }>;
  /** Refreshes whatever the app reads the plan from. */
  invalidate: () => Promise<unknown> | void;
  now?: () => number;
  sleep?: Sleep;
};

/**
 * Asks the server to catch up with a purchase or restore, then polls briefly
 * in case the first answer still reads FREE. Resolves with the lag in ms once
 * the server says PREMIUM, or null if it never did within the window. Never
 * throws: a sync failure must not break the purchase flow that already
 * succeeded on the device.
 */
export const pollPremiumConfirmation = async ({
  sync,
  invalidate,
  now = Date.now,
  sleep: wait = sleep,
}: ConfirmDeps): Promise<number | null> => {
  const startedAt = now();

  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
    try {
      const { plan } = await sync();

      if (plan === "PREMIUM") {
        await invalidate();

        return now() - startedAt;
      }
    } catch (error) {
      sendError(error);
    }

    if (attempt < CONFIRM_ATTEMPTS - 1) await wait(CONFIRM_INTERVAL_MS);
  }

  return null;
};

/**
 * Fire and forget: the caller does not await it, so the success state and the
 * close are never held up by the polling. Runs on the global tRPC context, so
 * it keeps going after the paywall unmounts.
 */
export const confirmPremium = async (source: PremiumConfirmationSource) => {
  const trpc = getTrcpContext();

  const lagMs = await pollPremiumConfirmation({
    invalidate: () =>
      Promise.all([trpc.user.me.invalidate(), trpc.myDog.get.invalidate()]),
    sync: () => trpc.client.payment.syncFromRevenueCat.mutate(),
  });

  if (lagMs === null) return;

  analytics.track({
    event_type: "Premium Server Confirmed",
    event_properties: { lag_ms: lagMs, source },
  });
};

export const useConfirmPremium = () => confirmPremium;
