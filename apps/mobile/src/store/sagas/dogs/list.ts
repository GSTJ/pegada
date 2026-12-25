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

// Without marking as unknown, saga complains about the swipe all type inference
export function* fetchUsersRequest(): unknown {
  const dogs: RootReducer["dogs"] = yield select(
    (state: RootReducer) => state.dogs,
  );

  try {
    const { items, meta } = yield call(
      getTrcpContext().client.swipe.deck.query,
      {
        limit: dogs.config.limit,

        // Avoids fetching dogs that are already on screen. Cards restored from
        // the last session are asked for again: this answer replaces them.
        notIn: dogs.config.lastSession
          ? []
          : dogs.request.data.map((dog) => dog.id),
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
  } catch (error) {
    if (getError(error, DogProfileRequiredError)) {
      yield put(Actions.dogs.list.profileRequired());
      router.replace(SceneName.CreateProfile);
      return;
    }
    sendError(error);

    const failure = {
      message: i18n.t("common.somethingWrong"),
      ...(!shouldRetryTransient(0, error) && { refused: true }),
    };
    yield put(Actions.dogs.list.failure(failure));
  }
}

export default all([
  takeLatest(ListAction.RefetchDogsRequest, fetchUsersRequest),
  takeLatest(ListAction.FetchDogsRequest, fetchUsersRequest),
]);
