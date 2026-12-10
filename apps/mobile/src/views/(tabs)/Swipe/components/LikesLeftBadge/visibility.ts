/**
 * The count shows from here down. Above it the limit is not worth a pixel of
 * the card; at three it is close enough that nobody should meet the wall blind.
 */
export const LIKES_LEFT_VISIBLE_AT = 3;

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
  remaining <= LIKES_LEFT_VISIBLE_AT;
