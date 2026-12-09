/** Past this, a far card is a thin city's story, not just a wide radius. */
const NEAREST_PAST_KM = 25;

export type DistanceBannerState =
  | { kind: "nearest"; km: number; city: string }
  | { kind: "beyond"; km: number; radiusKm: number };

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
 * The distance is the top card's own, rounded, so the number on the banner is
 * the number the card is at.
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
    typeof distance !== "number" ||
    typeof preferredRadiusKm !== "number" ||
    distance <= preferredRadiusKm
  ) {
    return null;
  }

  const km = Math.max(1, Math.round(distance));

  if (city && reason === "sparse" && distance > NEAREST_PAST_KM) {
    return { kind: "nearest", km, city };
  }

  return { kind: "beyond", km, radiusKm: preferredRadiusKm };
};
