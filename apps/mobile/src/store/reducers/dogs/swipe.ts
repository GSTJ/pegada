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
    /**
     * Cards swiped before `lastCardId` that the server has not answered yet,
     * kept so a swipe that fails can put its card back. A refetch forgets them:
     * the new deck brings back any dog the server never heard about.
     */
    unansweredCards: SwipeDog[];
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
     * Set while the cards came off the disk: `restored` until the swipe screen
     * asks for a new deck, `refreshing` until that answer is in.
     */
    lastSession?: "restored" | "refreshing";
    /** Dogs swiped since the deck was started, whatever became of the request. */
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
    unansweredCards: [],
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
 * to an older read must not overwrite a newer one, and swipes made in a row can
 * be answered in any order.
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
  MatchFound = "MATCH_FOUND",
  DeckFocused = "DECK_FOCUSED",
}

const asyncActions = createAsyncAction(
  SwipeAction.SwipeDogRequest,
  SwipeAction.SwipeDogSuccess,
  SwipeAction.SwipeDogFailure,
)<
  { id: string; swipeType: Swipe },
  { id: string },
  {
    /** Absent when there is no card to bring back. */
    id?: string;
    likeLimit?: number;
    likeLimitResetAt?: Date;
    /** From `nextQuotaSeq`, for a limit failure. */
    seq?: number;
  }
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

/** A swipe made a match, which gets its own screen. */
const matchFound = createAction(SwipeAction.MatchFound)<{
  matchDogId: string;
  matchId: string;
}>();

/** The deck is in front again, so a match that was waiting can be shown. */
const deckFocused = createAction(SwipeAction.DeckFocused)();

export const Actions = {
  ...asyncActions,
  swipeBack,
  swipeBackRefused,
  clearLikeLimit,
  removeCard,
  loadRemainingLikes,
  remainingLikesUpdated,
  matchFound,
  deckFocused,
};

/**
 * Where the card of an older swipe that failed goes back in: behind the last
 * one swiped, the one on top and the one showing under it, so nothing on screen
 * changes while a card is being dragged.
 */
const PUT_BACK_INDEX = 3;

const swipeUserRequest = (
  state: typeof initialState,
  { payload }: ActionType<typeof Actions.request>,
) =>
  produce(state, (draft) => {
    const { lastCardId, pendingSwipeId } = draft.config;
    const { data: dogs } = draft.request;

    const lastCardIndex = dogs.findIndex((dog) => dog.id === lastCardId);

    // we shouldn't ever discard the current dog
    // this way we are able to 'go back' and avoid flickering issues
    if (lastCardIndex !== -1) {
      const [lastCard] = draft.request.data.splice(lastCardIndex, 1);

      if (lastCard && lastCard.id === pendingSwipeId) {
        draft.config.unansweredCards.push(lastCard);
      }
    }

    draft.config.lastCardId = payload.id;
    draft.config.pendingSwipeId = payload.id;
    draft.config.swipedIds.push(payload.id);

    return draft;
  });

const swipeUserSuccess = (
  state: typeof initialState,
  { payload }: ActionType<typeof asyncActions.success>,
) =>
  produce(state, (draft) => {
    draft.config.unansweredCards = draft.config.unansweredCards.filter(
      (card) => card.id !== payload.id,
    );

    // An older swipe says nothing about the newest one, nor about the limit: it
    // may have gone through right before the like that was refused.
    if (draft.config.pendingSwipeId === payload.id) {
      draft.config.likeLimitResetAt = undefined;
      draft.config.pendingSwipeId = undefined;
    }

    return draft;
  });

const swipeUserError = (
  state: typeof initialState,
  { payload }: ActionType<typeof asyncActions.failure>,
) =>
  produce(state, (draft) => {
    const { config, request } = draft;

    // A limit failure is the server saying there is nothing left. Any other
    // failure says nothing about the limit.
    if (payload.likeLimitResetAt) {
      config.likeLimit = payload.likeLimit;
      config.likeLimitResetAt = payload.likeLimitResetAt;
      config.remainingLikes = 0;
      config.remainingLikesSeq = payload.seq;
    }

    // We should return to the last dog if we have a failure
    if (config.lastCardId === payload.id) config.lastCardId = undefined;
    if (config.pendingSwipeId === payload.id) config.pendingSwipeId = undefined;

    // An older dog is no longer in the deck, so its card is put back, unless a
    // new page already brought it.
    const card = config.unansweredCards.find((dog) => dog.id === payload.id);
    if (!card) return draft;

    config.unansweredCards = config.unansweredCards.filter(
      (dog) => dog.id !== payload.id,
    );
    if (!request.data.some((dog) => dog.id === payload.id)) {
      request.data.splice(PUT_BACK_INDEX, 0, card);
    }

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
    draft.config.unansweredCards = draft.config.unansweredCards.filter(
      (dog) => dog.id !== payload.id,
    );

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
