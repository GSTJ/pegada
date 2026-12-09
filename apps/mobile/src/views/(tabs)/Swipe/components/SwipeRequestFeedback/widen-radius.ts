import { DECK_RADIUS_STEPS_KM } from "@pegada/shared/constants/constants";

/**
 * The radius the "show dogs up to X km" button offers: the next step on the
 * same ladder the server widens through, past the one the person has now.
 *
 * Null when there is nothing to offer, which is a person with no radius (their
 * filters are something else) or one already at the widest step.
 */
export const getWidenedRadiusKm = (preferredRadiusKm: number | null | undefined) => {
  if (typeof preferredRadiusKm !== "number") return null;

  return DECK_RADIUS_STEPS_KM.find((km) => km > preferredRadiusKm) ?? null;
};
