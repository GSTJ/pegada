import { DECK_RADIUS_STEPS_KM } from "@pegada/shared/constants/constants";

/**
 * The radius the "show dogs up to X km" button offers: the next step on the
 * same ladder the server widens through, past the one the person has now.
 *
 * Null when there is nothing to offer: a person with no radius (their filters
 * are something else), one already at the widest step, or a deck that already
 * reached the unbounded step. The server walks past every radius on its own
 * before it gives up, so once it has done that a bigger radius would return
 * the same empty deck and the button would be a promise nobody could keep.
 */
export const getWidenedRadiusKm = ({
  preferredRadiusKm,
  reachedAnywhere,
}: {
  preferredRadiusKm: number | null | undefined;
  reachedAnywhere: boolean | null | undefined;
}) => {
  if (typeof preferredRadiusKm !== "number" || reachedAnywhere) return null;

  return DECK_RADIUS_STEPS_KM.find((km) => km > preferredRadiusKm) ?? null;
};

type AttributePreferences = {
  preferredBreedId?: string | null;
  preferredColor?: string | null;
  preferredMaxAge?: number | null;
  preferredMinAge?: number | null;
  preferredSize?: string | null;
};

/** Whether a breed, size, age or color preference is narrowing the deck. */
export const hasAttributePreferences = (
  dog: AttributePreferences | null | undefined,
) =>
  Boolean(
    dog &&
      (dog.preferredBreedId ||
        dog.preferredColor ||
        dog.preferredSize ||
        dog.preferredMinAge ||
        dog.preferredMaxAge),
  );
