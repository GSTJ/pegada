import type { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";
import type { RouterOutputs } from "@pegada/api";
import type { ActionType } from "typesafe-actions";

import { produce } from "immer";
import {
  createAction,
  createAsyncAction,
  createReducer,
} from "typesafe-actions";

export type SwipeDog = RouterOutputs["swipe"]["all"][number];

/** What the server said about the last page of the deck, besides its dogs. */
export type SwipeDeckMeta = RouterOutputs["swipe"]["deck"]["meta"];

type IInitialState = {
  request: {
    data: SwipeDog[];
    loading: boolean;
    error?: string;
  };
  config: {
    limit: number;
    hasMore: boolean;
    lastCardId?: string;
    /**
     * The card whose swipe request is in the air. A rewind asked for while it
     * is set would reach the server before the swipe it means to undo, so the
     * back button waits for it to clear on success or failure.
     */
    pendingSwipeId?: string;
    /** The free like allowance the server enforced when it last said no. */
    likeLimit?: number;
    likeLimitResetAt?: Date;
    /**
     * Free likes left in the rolling 24 hours, as the server last counted them.
     * `undefined` until the first answer, `null` for a user with no limit.
     */
    remainingLikes?: number | null;
    /** The newest read of the allowance that has been taken in. */
    remainingLikesSeq?: number;
    /** From the last page the server sent. Gone again on a refetch. */
    deckMeta?: SwipeDeckMeta;
    /**
     * Set while the cards are the ones the last session left on disk:
     * `restored` until the swipe screen asks for a new deck, `refreshing` until
     * that answer is in.
     */
    lastSession?: "restored" | "refreshing";
    /**
     * Every dog swiped or answered since the deck was started, whatever became
     * of the request. A deck asked for before the swipe can still list it.
     */
    swipedIds: string[];
  };
};

export const initialState: IInitialState = {
  request: {
    data: [],
    loading: true,
    error: undefined,
  },
  config: {
    limit: 15,
    hasMore: true,
    lastCardId: undefined,
    pendingSwipeId: undefined,
    likeLimit: undefined,
    likeLimitResetAt: undefined,
    remainingLikes: undefined,
    remainingLikesSeq: undefined,
    deckMeta: undefined,
    lastSession: undefined,
    swipedIds: [],
  },
};

let quotaSeq = 0;

/**
 * Numbers a read of the allowance at the moment it is asked for. A slow answer
 * to an older read must not overwrite a newer one, which is what `takeLatest`
 * leaves open when it drops a swipe halfway through.
 */
export const nextQuotaSeq = () => {
  quotaSeq += 1;
  return quotaSeq;
};

export enum SwipeAction {
  SwipeDogRequest = "SWIPE_DOG_REQUEST",
  SwipeDogSuccess = "SWIPE_DOG_SUCCESS",
  SwipeDogFailure = "SWIPE_DOG_FAILURE",
  SwipeBack = "SWIPE_BACK",
  SwipeBackRefused = "SWIPE_BACK_REFUSED",
  ClearLikeLimit = "CLEAR_LIKE_LIMIT",
  RemoveCard = "REMOVE_CARD",
  LoadRemainingLikes = "LOAD_REMAINING_LIKES",
  RemainingLikesUpdated = "REMAINING_LIKES_UPDATED",
}

const asyncActions = createAsyncAction(
  SwipeAction.SwipeDogRequest,
  SwipeAction.SwipeDogSuccess,
  SwipeAction.SwipeDogFailure,
)<
  { id: string; swipeType: Swipe },
  undefined,
  { likeLimit?: number; likeLimitResetAt?: Date }
>();

/** The server took the swipe on `id` back, so its card can come back. */
const swipeBack = createAction(SwipeAction.SwipeBack)<{ id: string }>();

/**
 * The server will not take the swipe on `id` back (nothing to undo, too old, or
 * no longer the latest). The card is gone for good, and the back button with it.
 */
const swipeBackRefused = createAction(SwipeAction.SwipeBackRefused)<{
  id: string;
}>();

const clearLikeLimit = createAction(SwipeAction.ClearLikeLimit)();

/**
 * Take one dog off the deck by id. For a dog answered somewhere other than the
 * deck (Likes You), so its card is not shown again and a later pass on it
 * cannot undo the answer the server already has.
 */
const removeCard = createAction(SwipeAction.RemoveCard)<{ id: string }>();

/** Asks the server for the allowance, for the deck's first paint. */
const loadRemainingLikes = createAction(SwipeAction.LoadRemainingLikes)();

const remainingLikesUpdated = createAction(SwipeAction.RemainingLikesUpdated)<{
  remainingLikes: number | null;
  /** From `nextQuotaSeq`, taken when the read started. Absent: always applied. */
  seq?: number;
}>();

export const Actions = {
  ...asyncActions,
  swipeBack,
  swipeBackRefused,
  clearLikeLimit,
  removeCard,
  loadRemainingLikes,
  remainingLikesUpdated,
};

const swipeUserRequest = (
  state: typeof initialState,
  { payload }: ActionType<typeof Actions.request>,
) =>
  produce(state, (draft) => {
    const { lastCardId } = draft.config;
    const { data: dogs } = draft.request;

    const lastCardIndex = dogs.findIndex((dog) => dog.id === lastCardId);

    // we shouldn't ever discard the current dog
    // this way we are able to 'go back' and avoid flickering issues
    if (lastCardIndex !== -1) {
      draft.request.data.splice(lastCardIndex, 1);
    }

    draft.config.lastCardId = payload.id;
    draft.config.pendingSwipeId = payload.id;
    draft.config.swipedIds.push(payload.id);

    return draft;
  });

const swipeUserSuccess = (state = initialState) =>
  produce(state, (draft) => {
    draft.config.likeLimitResetAt = undefined;
    draft.config.pendingSwipeId = undefined;

    return draft;
  });

const swipeUserError = (
  state: typeof initialState,
  { payload }: ActionType<typeof asyncActions.failure>,
) =>
  produce(state, (draft) => {
    draft.config.likeLimit = payload.likeLimit;
    draft.config.likeLimitResetAt = payload.likeLimitResetAt;

    // A limit failure is the server saying there is nothing left.
    if (payload.likeLimitResetAt) draft.config.remainingLikes = 0;

    // We should return to the last dog if we have a failure
    draft.config.lastCardId = undefined;
    draft.config.pendingSwipeId = undefined;

    return draft;
  });

const clearLikeLimitHandler = (state = initialState) =>
  produce(state, (draft) => {
    draft.config.likeLimitResetAt = undefined;

    return draft;
  });

const removeCardHandler = (
  state: typeof initialState,
  { payload }: ActionType<typeof removeCard>,
) =>
  produce(state, (draft) => {
    draft.request.data = draft.request.data.filter(
      (dog) => dog.id !== payload.id,
    );
    draft.config.swipedIds.push(payload.id);

    // The card "go back" would bring back is gone too.
    if (draft.config.lastCardId === payload.id) {
      draft.config.lastCardId = undefined;
    }

    return draft;
  });

const remainingLikesUpdatedHandler = (
  state: typeof initialState,
  { payload }: ActionType<typeof remainingLikesUpdated>,
) =>
  produce(state, (draft) => {
    const { remainingLikesSeq } = draft.config;

    // An answer to a read that started before the one already taken in is
    // stale, whichever order the network delivered them in.
    if (
      payload.seq !== undefined &&
      remainingLikesSeq !== undefined &&
      payload.seq < remainingLikesSeq
    ) {
      return draft;
    }

    draft.config.remainingLikes = payload.remainingLikes;
    if (payload.seq !== undefined) draft.config.remainingLikesSeq = payload.seq;

    return draft;
  });

// Only the swipe the server undid is put back. A late answer for an older card
// must not clear the one that was swiped since.
const swipeBackHandler = (
  state: typeof initialState,
  { payload }: ActionType<typeof swipeBack>,
) =>
  produce(state, (draft) => {
    draft.config.swipedIds = draft.config.swipedIds.filter(
      (id) => id !== payload.id,
    );

    if (draft.config.lastCardId === payload.id) {
      draft.config.lastCardId = undefined;
    }

    return draft;
  });

// The swipe stands, so the card that was kept for a rewind has to go, or
// clearing `lastCardId` would put it straight back on top of the deck.
const swipeBackRefusedHandler = (
  state: typeof initialState,
  { payload }: ActionType<typeof swipeBackRefused>,
) =>
  produce(state, (draft) => {
    if (draft.config.lastCardId !== payload.id) return draft;

    draft.request.data = draft.request.data.filter(
      (dog) => dog.id !== payload.id,
    );
    draft.config.lastCardId = undefined;

    return draft;
  });

export default createReducer<typeof initialState, ActionType<typeof Actions>>(
  initialState,
)
  .handleAction(Actions.request, swipeUserRequest)
  .handleAction(Actions.swipeBack, swipeBackHandler)
  .handleAction(Actions.swipeBackRefused, swipeBackRefusedHandler)
  .handleAction(asyncActions.failure, swipeUserError)
  .handleAction(asyncActions.success, swipeUserSuccess)
  .handleAction(Actions.clearLikeLimit, clearLikeLimitHandler)
  .handleAction(Actions.removeCard, removeCardHandler)
  .handleAction(Actions.remainingLikesUpdated, remainingLikesUpdatedHandler);
