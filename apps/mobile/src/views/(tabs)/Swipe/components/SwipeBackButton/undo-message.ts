import { SwipeUndoNotAllowedError } from "@pegada/shared/errors/errors";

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
