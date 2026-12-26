import type { RootReducer } from "@/store/reducers";
import type { RouterOutputs } from "@pegada/api";

import { router } from "expo-router";

import { DogProfileRequiredError } from "@pegada/shared/errors/errors";
import {
  all,
  call,
  delay,
  put,
  race,
  select,
  take,
  takeLatest,
} from "redux-saga/effects";

import { getTrcpContext } from "@/contexts/trcp-context";
import i18n from "@/i18n";
import { sendError } from "@/services/error-tracking";
import { getError } from "@/services/get-error";
import { shouldRetryTransient } from "@/services/transient-retry";
import { Actions } from "@/store/reducers";
import { ListAction } from "@/store/reducers/dogs/list";
import { SceneName } from "@/types/scene-name";

/** A page not in by now may never come, so it is asked for a second time. */
export const SECOND_DECK_REQUEST_MS = 4000;

type DeckInput = { limit: number; notIn: string[] };
type DeckQuery = (input: DeckInput) => Promise<RouterOutputs["swipe"]["deck"]>;

/**
 * The second request runs beside the first, not in its place: a server that is
 * only slow still answers the first one, and a request that hung is not waited
 * out. Swipes cannot do this, they stop once there are no cards left.
 */
const withSecondRequest = (query: DeckQuery) =>
  function* (input: DeckInput): Generator {
    const { first, second } = (yield race({
      first: call(query, input),
      second: call(function* (): Generator {
        yield delay(SECOND_DECK_REQUEST_MS);
        try {
          return yield call(query, input);
        } catch {
          // The first one still decides, and it times out by itself.
          yield take([]);
        }
      }),
    })) as { first?: RouterOutputs["swipe"]["deck"]; second?: unknown };

    return first ?? second;
  };

// Without marking as unknown, saga complains about the swipe all type inference
export function* fetchUsersRequest(): unknown {
  const dogs: RootReducer["dogs"] = yield select(
    (state: RootReducer) => state.dogs,
  );

  try {
    const { items, meta } = yield call(
      withSecondRequest(getTrcpContext().client.swipe.deck.query),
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
