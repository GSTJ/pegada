import { useEffect, useRef } from "react";

import { useUnsafeIsPremium } from "@/hooks/use-payments";

/**
 * Gaps between refetches, about twenty seconds in all. A purchase flips the
 * client's plan the moment RevenueCat says so, but the server only learns it
 * when the webhook lands, which is usually a second or two and sometimes more.
 */
export const UNLOCK_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 5_000];

/**
 * Refetch on the backoff above until `stillLocked` says the server let go.
 * Returns what stops it. Gives up quietly after the last delay: the screen
 * still refreshes on focus and on pull, so a slow webhook only costs a wait.
 */
export const startUnlockRetries = (
  refetch: () => Promise<unknown>,
  stillLocked: () => boolean,
  delays: readonly number[] = UNLOCK_RETRY_DELAYS_MS,
) => {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = (attempt: number) => {
    const delay = delays[attempt];
    if (delay === undefined) return;

    timer = setTimeout(async () => {
      // The server may have let go while this was waiting its turn.
      if (cancelled || !stillLocked()) return;

      try {
        await refetch();
      } catch {
        // A failed attempt is just a missed one, the next still runs.
      }

      if (!cancelled && stillLocked()) schedule(attempt + 1);
    }, delay);
  };

  schedule(0);

  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
  };
};

/**
 * Right after a purchase the client says Premium while the server still says
 * locked, so the Likes screen would sit on the paywall until the next refresh.
 * Watch for exactly that mismatch and refetch until the server catches up.
 * Reads the client plan through the same RevenueCat hook the rest of the app
 * uses, and does not touch the paywall.
 */
export const useRefetchUntilUnlocked = ({
  locked,
  refetch,
}: {
  locked: boolean;
  refetch: () => Promise<unknown>;
}) => {
  const isPremium = useUnsafeIsPremium();
  const latest = useRef({ locked, refetch });
  latest.current = { locked, refetch };

  const mismatch = isPremium && locked;

  useEffect(() => {
    if (!mismatch) return;

    return startUnlockRetries(
      () => latest.current.refetch(),
      () => latest.current.locked,
    );
  }, [mismatch]);
};
