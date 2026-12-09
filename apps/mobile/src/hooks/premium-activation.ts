/**
 * What happens between "the purchase sheet closed" and "the server agrees the
 * user is premium".
 *
 * The app believes premium the instant RevenueCat's SDK says so, but swipes are
 * gated on the plan stored on our server, and that only flips when the
 * RevenueCat webhook lands. A new buyer who swipes in that window gets the
 * like limit paywall they just paid to get rid of. This asks the server to
 * reconcile with RevenueCat, then keeps asking for a few seconds until it does.
 *
 * Kept free of React and React Native imports so it can be tested with plain
 * fake timers. `use-premium-activation.ts` wires it to the real app.
 */

export type ActivationSource = "purchase" | "restore";

type SyncResult = {
  plan: "FREE" | "PREMIUM";
  /** `revenuecat` when RevenueCat answered, `db` when we read our own row. */
  source: "revenuecat" | "db";
};

export type ActivationResult = {
  /** The server reported PREMIUM before polling gave up. */
  confirmed: boolean;
  /** Milliseconds from the start of the activation to the answer we acted on. */
  lagMs: number;
  /** How many times the server was asked. */
  attempts: number;
  source: ActivationSource;
};

export type ActivationDependencies = {
  /** `payment.syncFromRevenueCat`. May throw; that counts as "not yet". */
  sync: () => Promise<SyncResult>;
  /** Drops the stored like limit reset time so the deck stops saying "later". */
  clearLikeLimit: () => void;
  /** Takes down the like limit countdown Live Activity or notification. */
  endLikeLimitLiveStatus: () => Promise<void>;
  /** Refetches what the plan changes: the signed in user's dog, and the deck. */
  refreshAfterConfirmed: () => void | Promise<void>;
  refreshMyDog: () => void | Promise<void>;
  reportError: (error: unknown, context?: Record<string, unknown>) => void;
  /** `Premium Server Confirmed`: fired once, and only when the server agreed. */
  trackConfirmed: (properties: {
    lag_ms: number;
    source: ActivationSource;
  }) => void;
  wait?: (milliseconds: number) => Promise<void>;
  now?: () => number;
};

/** Asks again this many times after the first answer says FREE. */
export const POLL_ATTEMPTS = 5;
export const POLL_INTERVAL_MS = 2_000;

const sleep = (milliseconds: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/**
 * Never throws: it runs right after a purchase, and a failure in here must not
 * turn a successful payment into an error screen. Everything that goes wrong is
 * reported and the caller gets `confirmed: false`.
 */
export const runPremiumActivation = async (
  source: ActivationSource,
  dependencies: ActivationDependencies,
): Promise<ActivationResult> => {
  const {
    sync,
    clearLikeLimit,
    endLikeLimitLiveStatus,
    refreshAfterConfirmed,
    refreshMyDog,
    reportError,
    trackConfirmed,
    wait = sleep,
    now = Date.now,
  } = dependencies;
  const startedAt = now();

  // Local state first: it is instant, and it is the part the user sees. The
  // server may take seconds, and a "limit reached" card that outlives a
  // purchase is the bug.
  try {
    clearLikeLimit();
  } catch (error) {
    reportError(error, { scope: "premium-activation.clearLikeLimit" });
  }

  try {
    await endLikeLimitLiveStatus();
  } catch (error) {
    reportError(error, { scope: "premium-activation.endLiveStatus" });
  }

  let confirmed = false;
  let attempts = 0;

  // One call, then up to POLL_ATTEMPTS more. A thrown sync (RevenueCat down,
  // offline) is retried the same way a FREE answer is: the webhook may still
  // land while we wait.
  for (let attempt = 0; attempt <= POLL_ATTEMPTS && !confirmed; attempt += 1) {
    if (attempt > 0) {
      // The polls are sequential by nature: each waits on the previous answer.
      // oxlint-disable-next-line no-await-in-loop -- Sequential on purpose.
      await wait(POLL_INTERVAL_MS);
    }

    attempts += 1;

    try {
      // oxlint-disable-next-line no-await-in-loop -- Sequential on purpose.
      const result = await sync();
      confirmed = result.plan === "PREMIUM";
    } catch (error) {
      reportError(error, {
        scope: "premium-activation.sync",
        attempt: attempts,
        source,
      });
    }
  }

  const lagMs = now() - startedAt;

  if (confirmed) {
    try {
      trackConfirmed({ lag_ms: lagMs, source });
    } catch (error) {
      reportError(error, { scope: "premium-activation.track" });
    }
  }

  try {
    await refreshMyDog();
    if (confirmed) await refreshAfterConfirmed();
  } catch (error) {
    reportError(error, { scope: "premium-activation.refresh" });
  }

  return { confirmed, lagMs, attempts, source };
};
