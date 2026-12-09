import type { RootReducer } from "@/store/reducers/index";

import { createSelector } from "reselect";

export const getCards = createSelector(
  (state: RootReducer) => state.dogs.request,
  (request) => request.data,
);

export const getLastCardId = (state: RootReducer) =>
  state.dogs.config.lastCardId;

export const getActiveCards = createSelector(
  getCards,
  getLastCardId,
  (cards, lastCardId) => cards.filter((card) => card.id !== lastCardId),
);

export const getCurrentCardId = createSelector(
  getActiveCards,
  (activeCards) => activeCards[0]?.id,
);

/** The first photo of the card under the top one, which is the next to be seen. */
export const getNextCardFirstPhotoUrl = createSelector(
  getActiveCards,
  (activeCards) => activeCards[1]?.images?.[0]?.url ?? undefined,
);
