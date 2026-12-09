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
    /** The free like allowance the server enforced when it last said no. */
    likeLimit?: number;
    likeLimitResetAt?: Date;
    /**
     * Free likes left in the rolling 24 hours, as the server last counted them.
     * `undefined` until the first answer, `null` for a user with no limit.
     */
    remainingLikes?: number | null;
    /** From the last page the server sent. Gone again on a refetch. */
    deckMeta?: SwipeDeckMeta;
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
    likeLimit: undefined,
    likeLimitResetAt: undefined,
    remainingLikes: undefined,
    deckMeta: undefined,
  },
};

export enum SwipeAction {
  SwipeDogRequest = "SWIPE_DOG_REQUEST",
  SwipeDogSuccess = "SWIPE_DOG_SUCCESS",
  SwipeDogFailure = "SWIPE_DOG_FAILURE",
  SwipeBack = "SWIPE_BACK",
  ClearLikeLimit = "CLEAR_LIKE_LIMIT",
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

const swipeBack = createAction(SwipeAction.SwipeBack)();

const clearLikeLimit = createAction(SwipeAction.ClearLikeLimit)();

/** Asks the server for the allowance, for the deck's first paint. */
const loadRemainingLikes = createAction(SwipeAction.LoadRemainingLikes)();

const remainingLikesUpdated = createAction(SwipeAction.RemainingLikesUpdated)<{
  remainingLikes: number | null;
}>();

export const Actions = {
  ...asyncActions,
  swipeBack,
  clearLikeLimit,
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

    return draft;
  });

const swipeUserSuccess = (state = initialState) =>
  produce(state, (draft) => {
    draft.config.likeLimitResetAt = undefined;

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

    return draft;
  });

const clearLikeLimitHandler = (state = initialState) =>
  produce(state, (draft) => {
    draft.config.likeLimitResetAt = undefined;

    return draft;
  });

const remainingLikesUpdatedHandler = (
  state: typeof initialState,
  { payload }: ActionType<typeof remainingLikesUpdated>,
) =>
  produce(state, (draft) => {
    draft.config.remainingLikes = payload.remainingLikes;

    return draft;
  });

const swipeBackHandler = (state = initialState) =>
  produce(state, (draft) => {
    draft.config.lastCardId = undefined;

    return draft;
  });

export default createReducer<typeof initialState, ActionType<typeof Actions>>(
  initialState,
)
  .handleAction(Actions.request, swipeUserRequest)
  .handleAction(Actions.swipeBack, swipeBackHandler)
  .handleAction(asyncActions.failure, swipeUserError)
  .handleAction(asyncActions.success, swipeUserSuccess)
  .handleAction(Actions.clearLikeLimit, clearLikeLimitHandler)
  .handleAction(Actions.remainingLikesUpdated, remainingLikesUpdatedHandler);
