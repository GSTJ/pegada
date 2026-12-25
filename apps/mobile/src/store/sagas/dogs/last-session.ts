import type { Actions, RootReducer } from "@/store/reducers";
import type { ActionType } from "typesafe-actions";

import { all, call, select, takeEvery } from "redux-saga/effects";

import { forgetLastSession, saveLastDeck } from "@/services/last-session";
import { ListAction } from "@/store/reducers/dogs/list";
import { SwipeAction } from "@/store/reducers/dogs/swipe";

/**
 * Keeps the deck on disk equal to what is left of the one on screen, for the
 * next cold start (see services/last-session).
 *
 * A dog that was swiped stays out of it whatever became of the request. If the
 * swipe never reached the server, the server's own deck brings the dog back.
 */
export function* saveDeck({ type }: { type: string }) {
  const { config, request }: RootReducer["dogs"] = yield select(
    (state: RootReducer) => state.dogs,
  );

  yield call(
    saveLastDeck,
    {
      dogs: request.data.filter((dog) => !config.swipedIds.includes(dog.id)),
      meta: config.deckMeta,
    },
    { isFresh: type === ListAction.FetchDogsSuccess },
  );
}

/** No profile, or a server that will not serve this account a deck. */
export function* forgetRefusedDeck({
  payload,
}: ActionType<typeof Actions.dogs.list.failure>) {
  if (payload.refused) yield call(forgetLastSession);
}

export default all([
  takeEvery(
    [
      ListAction.FetchDogsSuccess,
      // Empties the deck on screen when a preference changed, so the old one
      // must not come back on the next launch.
      ListAction.RefetchDogsRequest,
      SwipeAction.SwipeDogRequest,
      SwipeAction.SwipeBack,
      SwipeAction.RemoveCard,
    ],
    saveDeck,
  ),
  takeEvery(ListAction.FetchDogsFailure, forgetRefusedDeck),
  takeEvery(ListAction.ProfileRequired, forgetLastSession),
]);
