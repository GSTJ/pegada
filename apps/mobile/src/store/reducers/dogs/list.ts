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
  RestoreDogs = "RESTORE_DOGS",
}

const asyncActions = createAsyncAction(
  ListAction.FetchDogsRequest,
  ListAction.FetchDogsSuccess,
  ListAction.FetchDogsFailure,
)<
  void,
  { dogs: SwipeDog[]; hasMore: boolean; meta?: SwipeDeckMeta },
  {
    message: string;
    /** The server answered and the answer was no, as opposed to no answer. */
    refused?: boolean;
  }
>();

const refetch = createAction(ListAction.RefetchDogsRequest)();

const profileRequired = createAction(ListAction.ProfileRequired)();

/** Puts the last session's cards on screen while the server is asked again. */
const restore = createAction(ListAction.RestoreDogs)<{
  dogs: SwipeDog[];
  meta?: SwipeDeckMeta;
}>();

export const Actions = { ...asyncActions, refetch, profileRequired, restore };

/** The card on top and the one that shows behind it while the top one moves. */
const CARDS_ON_SCREEN = 2;

const fetchUsersRequest = (state = initialState) =>
  produce(state, (draft) => {
    draft.request.loading = true;
    draft.request.error = undefined;

    return draft;
  });

// A new deck is not a new day: the allowance outlives the cards, so a refetch
// keeps the count on screen instead of blanking it until the next answer.
const refetchUsersRequest = (state = initialState): typeof initialState => {
  // The swipe screen's first request after a launch. The restored cards stay up
  // while it runs. Only that one: any later refetch means something about the
  // deck changed, and starts over.
  if (state.config.lastSession === "restored") {
    return { ...state, config: { ...state.config, lastSession: "refreshing" } };
  }

  return {
    ...initialState,
    config: {
      ...initialState.config,
      remainingLikes: state.config.remainingLikes,
      remainingLikesSeq: state.config.remainingLikesSeq,
    },
  };
};

const restoreUsers = (
  state: typeof initialState,
  { payload }: ActionType<typeof restore>,
): typeof initialState => {
  // A link straight to the swipe screen mounts it before the disk has been
  // read. If the server was faster than the disk, its deck stays.
  if (!state.request.loading || state.request.data.length > 0) return state;

  return {
    // Still `loading`: the request that replaces these cards is about to start.
    request: { ...state.request, data: payload.dogs },
    config: {
      ...state.config,
      deckMeta: payload.meta,
      lastSession: "restored",
    },
  };
};

/**
 * What a new page is added to. Normally everything already there. For the first
 * answer after a launch, only the cards the person can see (and the one kept
 * for a rewind): the server's deck replaces the rest of the restored one.
 */
const getKeptCards = ({ config, request }: typeof initialState) => {
  if (!config.lastSession) return request.data;

  const onScreen = new Set(
    request.data
      .filter((dog) => dog.id !== config.lastCardId)
      .slice(0, CARDS_ON_SCREEN)
      .map((dog) => dog.id),
  );

  return request.data.filter(
    (dog) => dog.id === config.lastCardId || onScreen.has(dog.id),
  );
};

const fetchUsersSuccess = (
  state: typeof initialState,
  { payload }: ActionType<typeof Actions.success>,
) =>
  produce(state, (draft) => {
    // The restored cards could be swiped while this answer was on its way, and
    // the server may have listed those dogs before it heard.
    const dogs = state.config.lastSession
      ? payload.dogs.filter((dog) => !state.config.swipedIds.includes(dog.id))
      : payload.dogs;

    draft.request.loading = false;
    draft.request.error = undefined;
    draft.request.data = [...getKeptCards(state), ...dogs].filter(
      (item, index, arr) =>
        // Sometimes the item order changes, messing up pagination.
        // In those cases the duplicated items returned needs to be removed
        arr.findIndex((current) => current.id === item.id) === index,
    );

    draft.config.hasMore = payload.hasMore;
    draft.config.deckMeta = payload.meta;
    draft.config.lastSession = undefined;

    return draft;
  });

const fetchUsersFailure = (
  state: typeof initialState,
  { payload }: ActionType<typeof Actions.failure>,
) =>
  produce(state, (draft) => {
    draft.request.loading = false;
    draft.request.error = payload.message;

    // A blocked account gets the error screen it always got, not old cards. A
    // connection that failed leaves them up.
    if (payload.refused && draft.config.lastSession) draft.request.data = [];
    draft.config.lastSession = undefined;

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
  .handleAction(Actions.refetch, refetchUsersRequest)
  .handleAction(Actions.restore, restoreUsers);
