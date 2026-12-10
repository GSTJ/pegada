/** Past this, a far card is a thin city's story, not just a wide radius. */
const NEAREST_PAST_KM = 25;

/**
 * Whether a card sits past the radius the person asked for, which only
 * happens when their own radius ran dry and the deck widened. A card with no
 * distance (a dog that never shared a location) is never past anything.
 */
export const isPastRadius = ({
  distance,
  preferredRadiusKm,
}: {
  distance: number | null | undefined;
  preferredRadiusKm: number | null | undefined;
}) =>
  typeof distance === "number" &&
  typeof preferredRadiusKm === "number" &&
  distance > preferredRadiusKm;

export type DistanceBannerState =
  | { kind: "nearest"; distanceKm: number; city: string }
  | { kind: "beyond"; distanceKm: number; radiusKm: number };

/**
 * What the banner above the deck should say, or null when it should not be
 * there at all.
 *
 * It exists for one situation: the card on top is farther away than the radius
 * the person asked for, because their own radius ran dry and the deck widened.
 * A card inside the radius needs no framing, and a card with no distance (a dog
 * that never shared a location) has nothing honest to say about it.
 *
 * "Nearest dogs are X km away, Pegada is new here" is a claim about the whole
 * area, so it needs both halves to be true: the card is past 25 km and the
 * server measured the supply as sparse. Anything else just says how far this
 * dog is, which is true of every card.
 *
 * The distance is the top card's own, in kilometers and unrounded: the unit
 * and the rounding belong to the display (`formatBannerDistance`), which can
 * be miles, so rounding here would round twice.
 */
export const getDistanceBanner = ({
  city,
  distance,
  preferredRadiusKm,
  reason,
}: {
  city: string | null | undefined;
  distance: number | null | undefined;
  preferredRadiusKm: number | null | undefined;
  reason?: "filters" | "sparse" | null;
}): DistanceBannerState | null => {
  if (
    !isPastRadius({ distance, preferredRadiusKm }) ||
    typeof distance !== "number" ||
    typeof preferredRadiusKm !== "number"
  ) {
    return null;
  }

  if (city && reason === "sparse" && distance > NEAREST_PAST_KM) {
    return { kind: "nearest", distanceKm: distance, city };
  }

  return { kind: "beyond", distanceKm: distance, radiusKm: preferredRadiusKm };
};
