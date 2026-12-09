/** The pill appears at this many likes left, so nobody meets the wall blind. */
export const PILL_VISIBLE_AT = 5;

/** From here the pill stops being informational and starts asking for attention. */
export const PILL_URGENT_AT = 3;

/**
 * `remaining` is `undefined` before the server has answered and `null` for a
 * user with no limit; neither has a number worth showing. Premium is checked
 * on its own because the store's plan can be ahead of the last response.
 */
export const shouldShowLikesLeft = ({
  isPremium,
  remaining,
}: {
  isPremium: boolean;
  remaining: number | null | undefined;
}) =>
  !isPremium &&
  typeof remaining === "number" &&
  remaining >= 0 &&
  remaining <= PILL_VISIBLE_AT;

export const isLikesLeftUrgent = (remaining: number) =>
  remaining <= PILL_URGENT_AT;
