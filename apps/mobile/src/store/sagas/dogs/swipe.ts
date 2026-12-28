import type { RootReducer } from "@/store/reducers";
import type { Channel } from "redux-saga";
import type { ActionType } from "typesafe-actions";

import { router } from "expo-router";

import {
  DogProfileRequiredError,
  DogUnavailableError,
  LikeLimitReachedError,
} from "@pegada/shared/errors/errors";
import { isBefore } from "date-fns/isBefore";
import {
  actionChannel,
  all,
  call,
  fork,
  put,
  race,
  select,
  take,
  takeEvery,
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
import { ListAction } from "@/store/reducers/dogs/list";
import { LogoutAction } from "@/store/reducers/dogs/logout";
import { nextQuotaSeq, SwipeAction } from "@/store/reducers/dogs/swipe";
import { SceneName } from "@/types/scene-name";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";
import { markLikesStale } from "@/views/LikesYou/likes-staleness";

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

/**
 * Taken from `nextQuotaSeq` when the like limit card went up. Swipes numbered
 * before it were in the air at that moment, and the card speaks for all of them.
 */
let likeLimitShownSeq = 0;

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
      yield put(
        Actions.dogs.swipe.matchFound({
          matchDogId: id,
          matchId: response.match.id,
        }),
      );

      yield call(getTrcpContext().match.getAll.invalidate);
    }

    // The swipe answered a like if that dog had liked us, so the Likes tab's
    // count and badge are a dog behind.
    markLikesStale(getTrcpContext().likes.received);
    void getTrcpContext().likes.count.invalidate();

    yield* applyLikeQuota(response, { seq });

    yield put(Actions.dogs.swipe.success({ id }));

    // Once the like limit is no longer active, take down the countdown Live
    // Activity/notification if one is up.
    const { likeLimitResetAt } = (yield select(
      (state: RootReducer) => state.dogs.config,
    )) as RootReducer["dogs"]["config"];
    if (!likeLimitResetAt) yield call(endLikeLimitLiveStatus);
  } catch (error: unknown) {
    if (getError(error, DogProfileRequiredError)) {
      // First, because the action below ends every swipe in the air, and this
      // is one of them.
      router.replace(SceneName.CreateProfile);
      yield put(Actions.dogs.list.profileRequired());
      return;
    }
    // Deleted or hidden since the deck was sent. The answer will not change, so
    // the card goes for good: put back, it could never be swiped past.
    if (getError(error, DogUnavailableError)) {
      yield put(Actions.dogs.swipe.removeCard({ id }));
      yield put(Actions.dogs.swipe.failure({}));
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
      if (seq > likeLimitShownSeq) {
        likeLimitShownSeq = nextQuotaSeq();
        showLikeLimitReached({ likeLimit, likeLimitResetAt });
      }
      // Glanceable countdown outside the app: Dynamic Island/lock screen on
      // iOS, a (promoted) countdown notification on Android.
      yield call(startLikeLimitLiveStatus, likeLimitResetAt);
      yield put(
        Actions.dogs.swipe.failure({ id, likeLimit, likeLimitResetAt, seq }),
      );
      return;
    }

    sendError(error);
    yield put(Actions.dogs.swipe.failure({ id }));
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
    // A failed page does not stop this: the next swipe asks again. Only a swipe
    // does, so a server that is down gets no loop.
    //
    // The next page is already on its way. Asking again makes `takeLatest` drop
    // it, and someone swiping faster than the server answers never gets one.
    request.loading ||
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

/**
 * One match screen at a time. Two swipes in a row can both be matches, and a
 * second screen on top of the first would cover it while its confetti, ad and
 * review timer run. The next one waits until the deck is in front again.
 */
const showMatches = function* (): Generator {
  const matches = (yield actionChannel(SwipeAction.MatchFound)) as Channel<
    ActionType<typeof Actions.dogs.swipe.matchFound>
  >;

  try {
    while (true) {
      const { payload } = (yield take(matches)) as ActionType<
        typeof Actions.dogs.swipe.matchFound
      >;
      router.push({ pathname: SceneName.NewMatch, params: payload });
      yield take(SwipeAction.DeckFocused);
    }
  } finally {
    matches.close();
  }
};

const watchSwipes = function* (): Generator {
  yield takeEvery(SwipeAction.SwipeDogRequest, handleSwipeUserRequest);
  yield takeLatest(SwipeAction.LoadRemainingLikes, loadRemainingLikes);
  yield fork(showMatches);
};

/**
 * Every swipe's answer is handled, whatever was swiped after it, until the
 * session ends. What is still in the air then is dropped, so nothing is shown
 * or written for someone who logged out or has no dog profile.
 */
const swipeSession = function* (): Generator {
  while (true) {
    yield race([
      call(watchSwipes),
      take([LogoutAction.Logout, ListAction.ProfileRequired]),
    ]);
  }
};

export default call(swipeSession);
