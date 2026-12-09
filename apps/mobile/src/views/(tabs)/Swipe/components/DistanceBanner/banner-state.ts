export type DistanceBannerState =
  | { kind: "nearest"; km: number; city: string }
  | { kind: "upTo"; km: number };

/**
 * What the banner above the deck should say, or null when it should not be
 * there at all.
 *
 * It exists for one situation: the card on top is farther away than the radius
 * the person asked for, because their own radius ran dry and the deck widened.
 * A card inside the radius needs no framing, and a card with no distance (a dog
 * that never shared a location) has nothing honest to say about it.
 *
 * The distance is the top card's own, rounded, so the number on the banner is
 * the number the card is at.
 */
export const getDistanceBanner = ({
  city,
  distance,
  preferredRadiusKm,
}: {
  city: string | null | undefined;
  distance: number | null | undefined;
  preferredRadiusKm: number | null | undefined;
}): DistanceBannerState | null => {
  if (
    typeof distance !== "number" ||
    typeof preferredRadiusKm !== "number" ||
    distance <= preferredRadiusKm
  ) {
    return null;
  }

  const km = Math.max(1, Math.round(distance));

  return city ? { kind: "nearest", km, city } : { kind: "upTo", km };
};
