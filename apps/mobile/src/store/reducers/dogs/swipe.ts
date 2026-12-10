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
  },
};

export enum SwipeAction {
  SwipeDogRequest = "SWIPE_DOG_REQUEST",
  SwipeDogSuccess = "SWIPE_DOG_SUCCESS",
  SwipeDogFailure = "SWIPE_DOG_FAILURE",
  SwipeBack = "SWIPE_BACK",
  ClearLikeLimit = "CLEAR_LIKE_LIMIT",
  RemoveCard = "REMOVE_CARD",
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

/**
 * Take one dog off the deck by id. For a dog answered somewhere other than the
 * deck (Likes You), so its card is not shown again and a later pass on it
 * cannot undo the answer the server already has.
 */
const removeCard = createAction(SwipeAction.RemoveCard)<{ id: string }>();

export const Actions = {
  ...asyncActions,
  swipeBack,
  clearLikeLimit,
  removeCard,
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

    // We should return to the last dog if we have a failure
    draft.config.lastCardId = undefined;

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

    // The card "go back" would bring back is gone too.
    if (draft.config.lastCardId === payload.id) {
      draft.config.lastCardId = undefined;
    }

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
  .handleAction(Actions.removeCard, removeCardHandler);
