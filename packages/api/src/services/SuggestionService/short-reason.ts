/**
 * "Filters" means the attribute preferences are what emptied the deck: at
 * least this many unswiped dogs are near without them, and fewer than the
 * second number are left with them.
 */
const FILTERS_MIN_UNSWIPED = 10;
const FILTERS_MAX_MATCHING = 3;

/** Under this many dogs within 25 km the area itself is the limit. */
const SPARSE_SUPPLY_BELOW = 30;

/**
 * Why a short deck is short, when that can be told.
 *
 * `filters`: plenty of dogs are nearby and the preferences hid most of them.
 * `sparse`: there simply are not many dogs around yet.
 */
export type DeckShortReason = "filters" | "sparse";

/**
 * Says why a short deck is short, from what was measured rather than guessed.
 *
 * "Filters" needs the preferences to be what hid the dogs: ten or more dogs
 * nobody has swiped on are nearby, and fewer than three of them survive the
 * attribute preferences. Dogs the viewer already swiped on do not count, so a
 * person who went through every dog around them is told the area is small, not
 * that their filters are tight. "Sparse" is an area with under thirty dogs, by
 * the raw count.
 */
export const getShortReason = ({
  matching25km,
  supply25km,
  unswiped25km,
}: {
  matching25km: number | null;
  supply25km: number | null;
  unswiped25km: number | null;
}): DeckShortReason | null => {
  if (supply25km === null) return null;

  if (
    unswiped25km !== null &&
    matching25km !== null &&
    unswiped25km >= FILTERS_MIN_UNSWIPED &&
    matching25km < FILTERS_MAX_MATCHING
  ) {
    return "filters";
  }

  return supply25km < SPARSE_SUPPLY_BELOW ? "sparse" : null;
};
