import type { RootReducer } from "@/store/reducers";
import type { ActionType } from "typesafe-actions";

import { router } from "expo-router";

import {
  DogProfileRequiredError,
  LikeLimitReachedError,
} from "@pegada/shared/errors/errors";
import { isBefore } from "date-fns/isBefore";
import { all, call, fork, put, select, takeLatest } from "redux-saga/effects";

import { showLikeLimitReached } from "@/components/LikeLimitReached";
import { getTrcpContext } from "@/contexts/trcp-context";
import { getIsPremium } from "@/hooks/use-payments";
import { sendError } from "@/services/error-tracking";
import { getError } from "@/services/get-error";
import {
  endLikeLimitLiveStatus,
  startLikeLimitLiveStatus,
} from "@/services/live-status";
import { Actions } from "@/store/reducers";
import { SwipeAction } from "@/store/reducers/dogs/swipe";
import { SceneName } from "@/types/scene-name";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

export const swipeUserRequest = function* ({
  payload,
}: ActionType<typeof Actions.dogs.swipe.request>): Generator {
  const { id, swipeType: _swipeType } = payload;

  try {
    // redux-saga's `yield` is `unknown` to TypeScript — the effect knows what it
    // resolves to, the generator signature cannot.
    const isPremium = (yield call(getIsPremium)) as boolean;

    // Anyone not confirmed premium (free, or plan still unknown) gets the
    // client pre-check. The server stays the source of truth.
    if (!isPremium && _swipeType !== Swipe.Dislike) {
      const { likeLimit, likeLimitResetAt } = (yield select(
        (state: RootReducer) => state.dogs.config,
      )) as RootReducer["dogs"]["config"];

      if (likeLimitResetAt && isBefore(new Date(), likeLimitResetAt)) {
        throw new LikeLimitReachedError({ likeLimit, likeLimitResetAt });
      }
    }

    const response = (yield call(getTrcpContext().client.swipe.swipe.mutate, {
      id,
      swipeType: _swipeType,
    })) as { match?: { id: string } } | undefined;

    if (response?.match) {
      router.push({
        pathname: SceneName.NewMatch,
        params: { matchDogId: id, matchId: response.match.id },
      });

      yield call(getTrcpContext().match.getAll.invalidate);
    }

    // The swipe answered a like if that dog had liked us, so the Likes tab's
    // count and badge are a dog behind.
    void getTrcpContext().likes.received.invalidate();
    void getTrcpContext().likes.count.invalidate();

    // A successful swipe means the like limit is no longer active, take
    // down the countdown Live Activity/notification if one is up.
    yield call(endLikeLimitLiveStatus);

    yield put(Actions.dogs.swipe.success());
  } catch (error: unknown) {
    if (getError(error, DogProfileRequiredError)) {
      yield put(Actions.dogs.swipe.failure({}));
      yield put(Actions.dogs.list.profileRequired());
      router.replace(SceneName.CreateProfile);
      return;
    }
    const likeLimitReachedError = getError(error, LikeLimitReachedError);
    if (likeLimitReachedError) {
      const { likeLimit, likeLimitResetAt } = likeLimitReachedError;
      showLikeLimitReached({ likeLimit, likeLimitResetAt });
      // Glanceable countdown outside the app: Dynamic Island/lock screen on
      // iOS, a (promoted) countdown notification on Android.
      yield call(startLikeLimitLiveStatus, likeLimitResetAt);
      yield put(Actions.dogs.swipe.failure({ likeLimit, likeLimitResetAt }));
      return;
    }

    sendError(error);
    yield put(Actions.dogs.swipe.failure({}));
  }
};

const FETCH_THRESHOLD = 5;

const handleCardFetching = function* () {
  const { request, config }: RootReducer["dogs"] = yield select(
    (state: RootReducer) => state.dogs,
  );

  if (
    request.data.length >= FETCH_THRESHOLD ||
    config.likeLimitResetAt ||
    request.error ||
    !config.hasMore
  ) {
    return;
  }

  yield put(Actions.dogs.list.request());
};

export function* handleSwipeUserRequest(
  props: ActionType<typeof Actions.dogs.swipe.request>,
) {
  yield all([fork(() => swipeUserRequest(props)), fork(handleCardFetching)]);
}

export default takeLatest(SwipeAction.SwipeDogRequest, handleSwipeUserRequest);
