import type { SwipeDeckMeta, SwipeDog } from "./swipe";
import type { ActionType } from "typesafe-actions";

import { produce } from "immer";
import {
  createAction,
  createAsyncAction,
  createReducer,
} from "typesafe-actions";

import { initialState } from "./swipe";

export enum ListAction {
  FetchDogsRequest = "FETCH_DOGS_REQUEST",
  RefetchDogsRequest = "REFETCH_DOGS_REQUEST",
  FetchDogsSuccess = "FETCH_SUCCESS",
  ProfileRequired = "DOG_PROFILE_REQUIRED",
  FetchDogsFailure = "FETCH_FAILURE",
}

const asyncActions = createAsyncAction(
  ListAction.FetchDogsRequest,
  ListAction.FetchDogsSuccess,
  ListAction.FetchDogsFailure,
)<
  void,
  { dogs: SwipeDog[]; hasMore: boolean; meta?: SwipeDeckMeta },
  { message: string }
>();

const refetch = createAction(ListAction.RefetchDogsRequest)();

const profileRequired = createAction(ListAction.ProfileRequired)();

export const Actions = { ...asyncActions, refetch, profileRequired };

const fetchUsersRequest = (state = initialState) =>
  produce(state, (draft) => {
    draft.request.loading = true;
    draft.request.error = undefined;

    return draft;
  });

// A new deck is not a new day: the allowance outlives the cards, so a refetch
// keeps the count on screen instead of blanking it until the next answer.
const refetchUsersRequest = (state = initialState) => ({
  ...initialState,
  config: {
    ...initialState.config,
    remainingLikes: state.config.remainingLikes,
    remainingLikesSeq: state.config.remainingLikesSeq,
  },
});

const fetchUsersSuccess = (
  state: typeof initialState,
  { payload }: ActionType<typeof Actions.success>,
) =>
  produce(state, (draft) => {
    draft.request.loading = false;
    draft.request.error = undefined;
    draft.request.data = [...draft.request.data, ...payload.dogs].filter(
      (item, index, arr) =>
        // Sometimes the item order changes, messing up pagination.
        // In those cases the duplicated items returned needs to be removed
        arr.findIndex((current) => current.id === item.id) === index,
    );

    draft.config.hasMore = payload.hasMore;
    draft.config.deckMeta = payload.meta;

    return draft;
  });

const fetchUsersFailure = (
  state: typeof initialState,
  { payload }: ActionType<typeof Actions.failure>,
) =>
  produce(state, (draft) => {
    draft.request.loading = false;
    draft.request.error = payload.message;

    return draft;
  });

export default createReducer<typeof initialState, ActionType<typeof Actions>>(
  initialState,
)
  .handleAction(Actions.profileRequired, () => ({
    request: { data: [], loading: false, error: undefined },
    config: { ...initialState.config, hasMore: false },
  }))
  .handleAction(Actions.request, fetchUsersRequest)
  .handleAction(Actions.success, fetchUsersSuccess)
  .handleAction(Actions.failure, fetchUsersFailure)
  .handleAction(Actions.refetch, refetchUsersRequest);
