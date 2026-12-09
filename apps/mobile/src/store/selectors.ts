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

export const getCurrentCard = createSelector(
  getActiveCards,
  (activeCards) => activeCards[0],
);

export const getCurrentCardId = createSelector(
  getCurrentCard,
  (card) => card?.id,
);

export const getDeckMeta = (state: RootReducer) =>
  state.dogs.config.deckMeta;

export const getRemainingLikes = (state: RootReducer) =>
  state.dogs.config.remainingLikes;

export const getPendingSwipeId = (state: RootReducer) =>
  state.dogs.config.pendingSwipeId;
