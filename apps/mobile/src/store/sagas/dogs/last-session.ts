import type { RootReducer } from "@/store/reducers";

import { call, select, takeEvery } from "redux-saga/effects";

import { saveLastDeck } from "@/services/last-session";
import { ListAction } from "@/store/reducers/dogs/list";
import { SwipeAction } from "@/store/reducers/dogs/swipe";

/**
 * Keeps the deck on disk equal to what is left of the one on screen (see
 * services/last-session). A swiped dog stays out of it even if the request
 * failed. When the server never heard of the swipe, its own deck brings the dog
 * back.
 */
const saveDeck = function* ({ type }: { type: string }) {
  const { config, request }: RootReducer["dogs"] = yield select(
    (state: RootReducer) => state.dogs,
  );

  yield call(
    saveLastDeck,
    {
      dogs: request.data.filter((dog) => !config.swipedIds.includes(dog.id)),
      meta: config.deckMeta,
    },
    {
      isFresh: type === ListAction.FetchDogsSuccess,
      isStart: type === ListAction.RefetchDogsRequest,
    },
  );
};

export default takeEvery(
  [
    ListAction.RefetchDogsRequest,
    ListAction.FetchDogsSuccess,
    ListAction.FetchDogsFailure,
    ListAction.ProfileRequired,
    SwipeAction.SwipeDogRequest,
    SwipeAction.RemoveCard,
  ],
  saveDeck,
);
