import type { RootReducer } from "@/store/reducers";
import type { ActionType } from "typesafe-actions";

import { router } from "expo-router";

import {
  DogProfileRequiredError,
  DogUnavailableError,
  LikeLimitReachedError,
} from "@pegada/shared/errors/errors";
import { isBefore } from "date-fns/isBefore";
import {
  all,
  call,
  cancelled,
  fork,
  put,
  select,
  takeLatest,
} from "redux-saga/effects";

import { showLikeLimitReached } from "@/components/LikeLimitReached";
import { getTrcpContext } from "@/contexts/trcp-context";
import { getIsPremium } from "@/hooks/use-payments";
import { sendError } from "@/services/error-tracking";
import { getError } from "@/services/get-error";
import {
  endLikeLimitLiveStatus,
  startLikeLimitLiveStatus,
} from "@/services/live-status";
import { prefetchOfferings } from "@/services/payments/prefetch-offerings";
import { Actions } from "@/store/reducers";
import { nextQuotaSeq, SwipeAction } from "@/store/reducers/dogs/swipe";
import { SceneName } from "@/types/scene-name";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

/**
 * From this many likes left the paywall is one tap away, so its plans are
 * fetched ahead of the tap instead of after it.
 */
export const OFFERINGS_PREFETCH_AT = 3;

type LikeQuota = { remainingLikes?: number | null };

/**
 * Takes the server's count into the store and, for someone close to the wall,
 * warms the paywall. `undefined` means the response said nothing about the
 * allowance (a pass), which must not overwrite what is on screen. `null` is a
 * user with no limit, who has no use for the plans.
 */
export const applyLikeQuota = function* (
  quota: LikeQuota | undefined,
  {
    prefetchAlways = false,
    seq,
  }: { prefetchAlways?: boolean; seq?: number } = {},
): Generator {
  const remainingLikes = quota?.remainingLikes;
  if (remainingLikes === undefined) return;

  yield put(Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes, seq }));

  if (remainingLikes === null) return;

  if (prefetchAlways || remainingLikes <= OFFERINGS_PREFETCH_AT) {
    yield call(prefetchOfferings);
  }
};

export const loadRemainingLikes = function* (): Generator {
  // Numbered before the read starts, so a swipe that answers while this one is
  // still on the wire is not overwritten by the older count.
  const seq = nextQuotaSeq();

  try {
    const quota = (yield call(
      getTrcpContext().client.swipe.remainingLikes.query,
    )) as LikeQuota;

    // Once after the app opens: whoever is on the free plan will meet the
    // paywall sooner or later, and the first paint is the cheap moment.
    yield* applyLikeQuota(quota, { prefetchAlways: true, seq });
  } catch (error) {
    // The pill is a nicety. A failed read leaves it hidden and the next swipe
    // response fills it in.
    sendError(error);
  }
};

export const swipeUserRequest = function* ({
  payload,
}: ActionType<typeof Actions.dogs.swipe.request>): Generator {
  const { id, swipeType: _swipeType } = payload;
  const seq = nextQuotaSeq();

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
    })) as ({ match?: { id: string } } & LikeQuota) | undefined;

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

    yield* applyLikeQuota(response, { seq });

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
    // Deleted or hidden since the deck was sent. The answer will not change, so
    // the card goes for good: put back, it could never be swiped past.
    if (getError(error, DogUnavailableError)) {
      yield put(Actions.dogs.swipe.removeCard({ id }));
      yield put(Actions.dogs.swipe.failure({}));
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
  } finally {
    // `takeLatest` drops this swipe the moment the next one starts, and the
    // server has counted it (or is about to) whether or not this saga lives to
    // hear so. Ask again rather than guess, so the pill is never off by one.
    if ((yield cancelled()) as boolean) {
      yield put(Actions.dogs.swipe.loadRemainingLikes());
    }
  }
};

const FETCH_THRESHOLD = 5;

const handleCardFetching = function* () {
  const { request, config }: RootReducer["dogs"] = yield select(
    (state: RootReducer) => state.dogs,
  );

  if (
    request.data.length >= FETCH_THRESHOLD ||
    // The deck that replaces the restored cards is already on its way.
    config.lastSession ||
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

export default all([
  takeLatest(SwipeAction.SwipeDogRequest, handleSwipeUserRequest),
  takeLatest(SwipeAction.LoadRemainingLikes, loadRemainingLikes),
]);
