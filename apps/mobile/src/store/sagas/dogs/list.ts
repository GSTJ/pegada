import type { RootReducer } from "@/store/reducers";

import { router } from "expo-router";

import { DogProfileRequiredError } from "@pegada/shared/errors/errors";
import { all, call, put, select, takeLatest } from "redux-saga/effects";

import { getTrcpContext } from "@/contexts/trcp-context";
import i18n from "@/i18n";
import { sendError } from "@/services/error-tracking";
import { getError } from "@/services/get-error";
import { shouldRetryTransient } from "@/services/transient-retry";
import { Actions } from "@/store/reducers";
import { ListAction } from "@/store/reducers/dogs/list";
import { SceneName } from "@/types/scene-name";

import { handleCardFetching } from "./swipe";

// Without marking as unknown, saga complains about the swipe all type inference
export function* fetchUsersRequest(): unknown {
  const dogs: RootReducer["dogs"] = yield select(
    (state: RootReducer) => state.dogs,
  );
  // The cards on screen came off the disk, so the whole deck is asked for
  // again, them included: this answer is what the rest of the deck becomes.
  const isRefreshing = dogs.config.lastSession === "refreshing";

  try {
    const { items, meta } = yield call(
      getTrcpContext().client.swipe.deck.query,
      {
        limit: dogs.config.limit,

        // Avoids fetching dogs that are already on screen
        notIn: isRefreshing ? [] : dogs.request.data.map((dog) => dog.id),
      },
    );

    // For each dog, mutate the cache, so that the dog is not fetched again
    for (const dog of items) {
      getTrcpContext().dog.get.setData({ id: dog.id }, dog);
    }

    yield put(
      Actions.dogs.list.success({
        dogs: items,
        hasMore: items.length === dogs.config.limit,
        meta,
      }),
    );

    // Nothing else was fetched while this was on its way, so a person who
    // swiped fast on a slow network may already need the page after it.
    if (isRefreshing) yield call(handleCardFetching);
  } catch (error) {
    if (getError(error, DogProfileRequiredError)) {
      yield put(Actions.dogs.list.profileRequired());
      router.replace(SceneName.CreateProfile);
      return;
    }
    sendError(error);

    const failure = { message: i18n.t("common.somethingWrong") };
    yield put(
      Actions.dogs.list.failure(
        shouldRetryTransient(0, error)
          ? failure
          : { ...failure, refused: true },
      ),
    );
  }
}

export default all([
  takeLatest(ListAction.RefetchDogsRequest, fetchUsersRequest),
  takeLatest(ListAction.FetchDogsRequest, fetchUsersRequest),
]);
