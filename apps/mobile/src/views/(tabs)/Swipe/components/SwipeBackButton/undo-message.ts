import {
  PremiumRequiredError,
  SwipeUndoNotAllowedError,
} from "@pegada/shared/errors/errors";

import { getError } from "@/services/get-error";

/**
 * Which line the toast says when a rewind did not go through, from what the
 * server refused. A swipe that made a match gets its own explanation, because
 * the way out there is to unmatch; any other refusal means the moment to undo
 * has passed; everything else is a failure worth trying again.
 */
export const getUndoFailureMessageKey = (error: unknown) => {
  const refusal = getError(error, SwipeUndoNotAllowedError);

  if (refusal?.reason === "match") return "swipeBack.matched" as const;
  if (refusal) return "swipeBack.unavailable" as const;

  return "swipeBack.failed" as const;
};

/** The server says a rewind is Premium only, whatever the app thought. */
export const isPremiumRequired = (error: unknown) =>
  Boolean(getError(error, PremiumRequiredError));

/**
 * The swipe is final: it is past the window or no longer the latest (or it made
 * a match), so no later tap can undo it and the button has nothing to offer.
 */
export const isSwipeStanding = (error: unknown) =>
  Boolean(getError(error, SwipeUndoNotAllowedError));
