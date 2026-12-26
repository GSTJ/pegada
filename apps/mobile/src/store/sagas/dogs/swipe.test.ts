import { configureStore, Tuple } from "@reduxjs/toolkit";
import { produce } from "immer";
import createSagaMiddleware, { runSaga } from "redux-saga";
import { all } from "redux-saga/effects";

import { prefetchOfferings } from "@/services/payments/prefetch-offerings";
import rootReducer, { Actions } from "@/store/reducers";
import listSaga, { SECOND_DECK_REQUEST_MS } from "@/store/sagas/dogs/list";
import { getCurrentCardId } from "@/store/selectors";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

import swipeSaga, {
  applyLikeQuota,
  loadRemainingLikes,
  OFFERINGS_PREFETCH_AT,
  swipeUserRequest,
} from "./swipe";

const mockQuery = jest.fn();
const mockMutate = jest.fn();
const mockDeckQuery = jest.fn();
const mockInvalidateReceived = jest.fn();
const mockInvalidateCount = jest.fn();
let mockIsPremium = false;

jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { replace: jest.fn(), push: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => ({
    client: {
      swipe: {
        deck: { query: mockDeckQuery },
        swipe: { mutate: mockMutate },
        remainingLikes: { query: mockQuery },
      },
    },
    dog: { get: { setData: jest.fn() } },
    match: { getAll: { invalidate: jest.fn() } },
    likes: {
      received: { invalidate: mockInvalidateReceived },
      count: { invalidate: mockInvalidateCount },
    },
  }),
}));
jest.mock<Record<string, unknown>>("@/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));
jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  getIsPremium: () => mockIsPremium,
}));
jest.mock<Record<string, unknown>>("@/components/LikeLimitReached", () => ({
  showLikeLimitReached: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/live-status", () => ({
  endLikeLimitLiveStatus: jest.fn(),
  startLikeLimitLiveStatus: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));
jest.mock<Record<string, unknown>>(
  "@/services/payments/prefetch-offerings",
  () => ({
    prefetchOfferings: jest.fn(),
  }),
);
jest.mock<Record<string, unknown>>(
  "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture",
  () => ({
    Swipe: { Dislike: "NOT_INTERESTED", Like: "INTERESTED" },
  }),
);

const mockPrefetch = jest.mocked(prefetchOfferings);

/** Runs a saga against a real reducer so the store ends up where the app's would. */
const run = async <Args extends unknown[]>(
  saga: (...args: Args) => Generator,
  ...args: Args
) => {
  let state = rootReducer(undefined, { type: "@@INIT" });
  const dispatched: unknown[] = [];

  await runSaga(
    {
      dispatch: (action: { type: string }) => {
        dispatched.push(action);
        state = rootReducer(state, action as Parameters<typeof rootReducer>[1]);
      },
      getState: () => state,
    },
    saga,
    ...args,
  ).toPromise();

  return { dispatched, state };
};

beforeEach(() => {
  mockQuery.mockReset();
  mockMutate.mockReset();
  mockDeckQuery.mockReset();
  mockInvalidateReceived.mockReset();
  mockInvalidateCount.mockReset();
  mockPrefetch.mockClear();
  mockIsPremium = false;
});

describe("applyLikeQuota", () => {
  it("stores the count and skips the paywall prefetch while it is far off", async () => {
    const { state } = await run(applyLikeQuota, {
      remainingLikes: OFFERINGS_PREFETCH_AT + 1,
    });

    expect(state.dogs.config.remainingLikes).toBe(OFFERINGS_PREFETCH_AT + 1);
    expect(mockPrefetch).not.toHaveBeenCalled();
  });

  it.each([OFFERINGS_PREFETCH_AT, 1, 0])(
    "warms the paywall plans at %i likes left",
    async (remainingLikes) => {
      await run(applyLikeQuota, { remainingLikes });

      expect(mockPrefetch).toHaveBeenCalledTimes(1);
    },
  );

  it("never prefetches for someone with no limit", async () => {
    const { state } = await run(applyLikeQuota, {
      remainingLikes: null,
    });

    expect(state.dogs.config.remainingLikes).toBeNull();
    expect(mockPrefetch).not.toHaveBeenCalled();
  });

  it("ignores a response that says nothing about the allowance", async () => {
    const { dispatched } = await run(applyLikeQuota, {});

    expect(dispatched).toStrictEqual([]);
    expect(mockPrefetch).not.toHaveBeenCalled();
  });
});

describe("loadRemainingLikes", () => {
  it("fills the count and prefetches once for a free user", async () => {
    mockQuery.mockResolvedValue({ likeLimit: 10, remainingLikes: 8 });

    const { state } = await run(loadRemainingLikes);

    expect(state.dogs.config.remainingLikes).toBe(8);
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });

  it("leaves the pill hidden when the read fails", async () => {
    mockQuery.mockRejectedValue(new Error("offline"));

    const { state } = await run(loadRemainingLikes);

    expect(state.dogs.config.remainingLikes).toBeUndefined();
    expect(mockPrefetch).not.toHaveBeenCalled();
  });
});

describe("swiping", () => {
  it("takes the count off the swipe response", async () => {
    mockMutate.mockResolvedValue({ interest: {}, remainingLikes: 3 });

    const { state } = await run(
      swipeUserRequest,
      Actions.dogs.swipe.request({ id: "dog-1", swipeType: Swipe.Like }),
    );

    expect(state.dogs.config.remainingLikes).toBe(3);
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the count when the response is a pass with no allowance", async () => {
    mockMutate.mockResolvedValue({ interest: {} });

    const { dispatched } = await run(
      swipeUserRequest,
      Actions.dogs.swipe.request({ id: "dog-1", swipeType: Swipe.Dislike }),
    );

    expect(dispatched).not.toContainEqual(
      expect.objectContaining({ type: "REMAINING_LIKES_UPDATED" }),
    );
  });
});

describe("a swipe in flight", () => {
  const swipeAction = Actions.dogs.swipe.request({
    id: "dog-1",
    swipeType: Swipe.Like,
  });

  /**
   * Does what the store does for a swipe: the reducer sees the request first,
   * then the saga runs, and the test gets to look at the state in between.
   */
  const startSwipe = () => {
    let state = rootReducer(undefined, swipeAction);
    const dispatched: { type: string }[] = [];

    const task = runSaga(
      {
        dispatch: (action: { type: string }) => {
          dispatched.push(action);
          state = rootReducer(
            state,
            action as Parameters<typeof rootReducer>[1],
          );
        },
        getState: () => state,
      },
      swipeUserRequest,
      swipeAction,
    );

    return { dispatched, getState: () => state, task };
  };

  const deferred = <T>() => {
    let settle!: (value: T) => void;
    let fail!: (reason: unknown) => void;
    const promise = new Promise<T>((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });

    return { promise, reject: fail, resolve: settle };
  };

  it("keeps the rewind off until the server has answered the swipe", async () => {
    const answer = deferred<unknown>();
    mockMutate.mockReturnValue(answer.promise);
    const { getState, task } = startSwipe();

    // Mid-flight: the back button reads this and stays disabled, so no undo
    // can overtake the swipe it means to take back.
    expect(getState().dogs.config.pendingSwipeId).toBe("dog-1");

    answer.resolve({ interest: {}, remainingLikes: 4 });
    await task.toPromise();

    expect(getState().dogs.config.pendingSwipeId).toBeUndefined();
    expect(getState().dogs.config.remainingLikes).toBe(4);
  });

  it("clears the pending swipe when the request fails", async () => {
    const answer = deferred<unknown>();
    mockMutate.mockReturnValue(answer.promise);
    const { getState, task } = startSwipe();

    expect(getState().dogs.config.pendingSwipeId).toBe("dog-1");

    answer.reject(new Error("offline"));
    await task.toPromise();

    expect(getState().dogs.config.pendingSwipeId).toBeUndefined();
    expect(getState().dogs.config.lastCardId).toBeUndefined();
  });

  it("asks the server for the count again when a newer swipe cancels it", async () => {
    mockMutate.mockReturnValue(deferred<unknown>().promise);
    const { dispatched, task } = startSwipe();

    task.cancel();
    await task.toPromise();

    expect(dispatched).toContainEqual(Actions.dogs.swipe.loadRemainingLikes());
  });

  it("numbers each read of the count, the swipe's and the reload's", async () => {
    mockMutate.mockResolvedValue({ interest: {}, remainingLikes: 2 });
    mockQuery.mockResolvedValue({ likeLimit: 10, remainingLikes: 3 });

    const swiped = await run(swipeUserRequest, swipeAction);
    const loaded = await run(loadRemainingLikes);

    const seqOf = (dispatched: unknown[]) =>
      (
        dispatched.find(
          (action) =>
            (action as { type: string }).type === "REMAINING_LIKES_UPDATED",
        ) as { payload: { seq: number } }
      ).payload.seq;

    expect(seqOf(loaded.dispatched)).toBeGreaterThan(seqOf(swiped.dispatched));
  });
});

describe("the next page of the deck", () => {
  const page = (from: number, length: number) => ({
    items: Array.from({ length }, (_, index) => ({
      id: `dog-${from + index}`,
    })),
  });
  // A turn of the queue that fake timers leave alone.
  const settle = () =>
    new Promise((resolve) => {
      process.nextTick(resolve);
    });

  /** The app's store and sagas, with every deck request left for the test to answer. */
  const openDeck = async () => {
    const answers: ((value: unknown) => void)[] = [];
    mockDeckQuery.mockImplementation(() => {
      const answer = new Promise((resolve) => {
        answers.push(resolve);
      });
      return answer;
    });
    mockMutate.mockResolvedValue({});

    const sagas = createSagaMiddleware();
    const store = configureStore({
      reducer: rootReducer,
      middleware: () => new Tuple(sagas),
    });
    const task = sagas.run(function* () {
      yield all([listSaga, swipeSaga]);
    });
    const swipeTopCards = async (count: number) => {
      for (let swipes = 0; swipes < count; swipes += 1) {
        const id = getCurrentCardId(store.getState())!;
        store.dispatch(
          Actions.dogs.swipe.request({ id, swipeType: Swipe.Dislike }),
        );
        // oxlint-disable-next-line no-await-in-loop -- One swipe after the other, as a person does it.
        await settle();
      }
    };

    store.dispatch(Actions.dogs.list.refetch());
    // A full page, so the server has more to give.
    answers[0]!(page(0, 15));
    await settle();

    return { answers, store, swipeTopCards, task };
  };

  it("is asked for once however many swipes happen while it is on its way", async () => {
    const { answers, store, swipeTopCards, task } = await openDeck();

    // The twelfth swipe leaves fewer than five cards, then two more.
    await swipeTopCards(14);

    expect(mockDeckQuery).toHaveBeenCalledTimes(2);

    answers[1]!(page(15, 15));
    await settle();

    expect(store.getState().dogs.request.data.at(-1)?.id).toBe("dog-29");

    // Once it is in, a deck that runs short again asks again.
    await swipeTopCards(13);

    expect(mockDeckQuery).toHaveBeenCalledTimes(3);

    task.cancel();
  });

  it("is asked for again when it never arrives, with no swipe left to do it", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick"] });
    const { answers, store, swipeTopCards, task } = await openDeck();

    await swipeTopCards(15);
    expect(getCurrentCardId(store.getState())).toBeUndefined();

    await jest.advanceTimersByTimeAsync(SECOND_DECK_REQUEST_MS);
    expect(mockDeckQuery).toHaveBeenCalledTimes(3);

    answers[2]!(page(15, 15));
    await jest.advanceTimersByTimeAsync(SECOND_DECK_REQUEST_MS);

    expect(getCurrentCardId(store.getState())).toBe("dog-15");
    expect(mockDeckQuery).toHaveBeenCalledTimes(3);

    task.cancel();
    jest.useRealTimers();
  });

  it("is asked for again by the swipe after one that failed", async () => {
    const { store, swipeTopCards, task } = await openDeck();
    mockDeckQuery.mockRejectedValueOnce(new Error("Network request failed"));

    await swipeTopCards(12);

    expect(store.getState().dogs.request.error).toBeDefined();

    await swipeTopCards(1);

    expect(mockDeckQuery).toHaveBeenCalledTimes(3);
    expect(store.getState().dogs.request.error).toBeUndefined();

    task.cancel();
  });
});

describe("the Likes tab", () => {
  it("refreshes after a swipe that went through", async () => {
    mockMutate.mockResolvedValue({});

    await run(
      swipeUserRequest,
      Actions.dogs.swipe.request({ id: "target", swipeType: Swipe.Like }),
    );

    // The list is marked stale, not downloaded after every swipe.
    expect(mockInvalidateReceived).toHaveBeenNthCalledWith(1, undefined, {
      refetchType: "none",
    });
    expect(mockInvalidateCount).toHaveBeenCalledTimes(1);
  });

  it("is left alone when the swipe failed", async () => {
    mockMutate.mockRejectedValue(new Error("network failed"));

    await run(
      swipeUserRequest,
      Actions.dogs.swipe.request({ id: "target", swipeType: Swipe.Dislike }),
    );

    expect(mockInvalidateReceived).not.toHaveBeenCalled();
    expect(mockInvalidateCount).not.toHaveBeenCalled();
  });
});

describe("removeCard", () => {
  const dog = (id: string) => ({ id }) as never;

  // Copied rather than edited in place: the reducer's initial state is one
  // shared object, and a test that writes to it leaks into the next.
  const withDeck = (ids: string[], lastCardId?: string) =>
    produce(rootReducer(undefined, { type: "init" }), (draft) => {
      draft.dogs.request.data = ids.map(dog);
      draft.dogs.config.lastCardId = lastCardId;
    });

  it("takes a dog off the deck by id", () => {
    const next = rootReducer(
      withDeck(["a", "b", "c"]),
      Actions.dogs.swipe.removeCard({ id: "b" }),
    );

    expect(next.dogs.request.data.map((card) => card.id)).toStrictEqual([
      "a",
      "c",
    ]);
  });

  it("forgets a go-back target that was that dog", () => {
    const next = rootReducer(
      withDeck(["a", "b"], "b"),
      Actions.dogs.swipe.removeCard({ id: "b" }),
    );

    expect(next.dogs.config.lastCardId).toBeUndefined();
  });

  it("leaves the deck alone for a dog that is not on it", () => {
    const next = rootReducer(
      withDeck(["a", "b"], "a"),
      Actions.dogs.swipe.removeCard({ id: "zzz" }),
    );

    expect(next.dogs.request.data.map((card) => card.id)).toStrictEqual([
      "a",
      "b",
    ]);
    expect(next.dogs.config.lastCardId).toBe("a");
  });
});
