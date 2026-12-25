import type { SwipeDog } from "@/store/reducers/dogs/swipe";

import { router } from "expo-router";

import {
  DogProfileRequiredError,
  DogUnavailableError,
  LikeLimitReachedError,
} from "@pegada/shared/errors/errors";
import { configureStore, Tuple } from "@reduxjs/toolkit";
import createSagaMiddleware from "redux-saga";

import { showLikeLimitReached } from "@/components/LikeLimitReached";
import {
  endLikeLimitLiveStatus,
  startLikeLimitLiveStatus,
} from "@/services/live-status";
import rootReducer, { Actions } from "@/store/reducers";
import { getCurrentCardId } from "@/store/selectors";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

import swipeSaga from "./swipe";

const mockMutate = jest.fn();
const mockInvalidateMatches = jest.fn();

jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { replace: jest.fn(), push: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => ({
    client: { swipe: { swipe: { mutate: mockMutate } } },
    match: { getAll: { invalidate: mockInvalidateMatches } },
    likes: {
      received: { invalidate: jest.fn() },
      count: { invalidate: jest.fn() },
    },
  }),
}));
jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  getIsPremium: () => false,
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
  () => ({ prefetchOfferings: jest.fn() }),
);
jest.mock<Record<string, unknown>>(
  "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture",
  () => ({
    Swipe: { Dislike: "NOT_INTERESTED", Like: "INTERESTED" },
  }),
);

type Answer = { resolve: (value: unknown) => void; reject: (e: Error) => void };

const dogs = (ids: string) =>
  [...ids].map((id) => ({ id })) as unknown as SwipeDog[];

const settle = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** The app's store and swipe saga, with the test answering each swipe. */
const openDeck = (ids = "abcdefgh") => {
  const answers: Record<string, Answer> = {};
  mockMutate.mockImplementation(({ id }: { id: string }) => {
    const answer = new Promise((resolve, reject) => {
      answers[id] = { resolve, reject };
    });
    return answer;
  });

  const sagas = createSagaMiddleware();
  const store = configureStore({
    reducer: rootReducer,
    middleware: () => new Tuple(sagas),
  });
  sagas.run(function* () {
    yield swipeSaga;
  });
  store.dispatch(
    Actions.dogs.list.success({ dogs: dogs(ids), hasMore: false }),
  );

  return {
    store,
    config: () => store.getState().dogs.config,
    deck: () =>
      store
        .getState()
        .dogs.request.data.map((dog) => dog.id)
        .join(""),
    like: (swiped: string) => {
      for (const id of swiped) {
        store.dispatch(
          Actions.dogs.swipe.request({ id, swipeType: Swipe.Like }),
        );
      }
    },
    answer: async (id: string, value: unknown) => {
      if (value instanceof Error) answers[id]!.reject(value);
      else answers[id]!.resolve(value);
      await settle();
    },
  };
};

const offline = () => new Error("Network request failed");
const match = (id: string) => ({ match: { id: `match-${id}` } });
const matchScreen = (id: string) => ({
  pathname: "/new-match",
  params: { matchDogId: id, matchId: `match-${id}` },
});
const limit = () =>
  new LikeLimitReachedError({
    likeLimit: 10,
    likeLimitResetAt: new Date(Date.now() + 60_000),
  });

describe("an older swipe that is answered after a newer one started", () => {
  it("still shows its match and refreshes the match list", async () => {
    const { answer, like } = openDeck();
    like("ab");

    await answer("a", match("a"));

    expect(router.push).toHaveBeenCalledWith(matchScreen("a"));
    expect(mockInvalidateMatches).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["went through", {}],
    ["failed", offline()],
  ])("leaves the newer one alone when it %s", async (_name, value) => {
    const { answer, config, like, store } = openDeck();
    like("ab");

    await answer("a", value);

    // The back button reads these two: it still waits, and still means "b".
    expect(config().pendingSwipeId).toBe("b");
    expect(config().lastCardId).toBe("b");
    expect(getCurrentCardId(store.getState())).toBe("c");

    await answer("b", {});

    expect(config().pendingSwipeId).toBeUndefined();
    expect(config().lastCardId).toBe("b");
  });
});

describe("swipes that never reached the server", () => {
  it("all come back once, under the two cards on screen", async () => {
    const { answer, deck, like, store } = openDeck();
    like("abcde");

    for (const id of "abcd") {
      // oxlint-disable-next-line no-await-in-loop -- One answer after the other, as they arrive.
      await answer(id, offline());

      // "e" is kept for a rewind, "f" is on top and "g" shows under it.
      expect(deck().slice(0, 3)).toBe("efg");
    }
    await answer("e", offline());

    expect([...deck()].sort().join("")).toBe("abcdefgh");
    // The last one swiped comes back on top, as it always did.
    expect(getCurrentCardId(store.getState())).toBe("e");
    expect(mockMutate).toHaveBeenCalledTimes(5);
  });

  it("does not add a card a new page already brought back", async () => {
    const { answer, deck, like, store } = openDeck("abcd");
    like("ab");
    store.dispatch(
      Actions.dogs.list.success({ dogs: dogs("xa"), hasMore: false }),
    );

    await answer("a", offline());

    expect(deck()).toBe("bcdxa");
  });

  it("does not put an old card in a deck that was started over", async () => {
    const { answer, deck, like, store } = openDeck();
    like("ab");
    store.dispatch(Actions.dogs.list.refetch());
    store.dispatch(
      Actions.dogs.list.success({ dogs: dogs("xyz"), hasMore: false }),
    );

    await answer("a", offline());
    await answer("b", offline());

    expect(deck()).toBe("xyz");
  });

  it("leaves out a dog that is gone or was answered in the Likes tab", async () => {
    const { answer, deck, like, store } = openDeck("abcde");
    like("abc");
    store.dispatch(Actions.dogs.swipe.removeCard({ id: "b" }));

    await answer("a", new DogUnavailableError());
    await answer("b", offline());

    expect(deck()).toBe("cde");
  });
});

describe("two matches in a row", () => {
  it("show one at a time, the second once the deck is back in front", async () => {
    const { answer, like, store } = openDeck();
    like("ab");
    await answer("a", match("a"));
    await answer("b", match("b"));

    expect(router.push).toHaveBeenCalledTimes(1);

    store.dispatch(Actions.dogs.swipe.deckFocused());

    expect(router.push).toHaveBeenCalledTimes(2);
    expect(router.push).toHaveBeenLastCalledWith(matchScreen("b"));
  });
});

describe("the like limit with several likes in the air", () => {
  it("shows one card, then one more for the next like", async () => {
    const { answer, config, deck, like } = openDeck();
    like("abcd");
    for (const id of "abcd") {
      // oxlint-disable-next-line no-await-in-loop -- One answer after the other, as they arrive.
      await answer(id, limit());
    }

    expect(showLikeLimitReached).toHaveBeenCalledTimes(1);
    expect(config().remainingLikes).toBe(0);
    expect([...deck()].sort().join("")).toBe("abcdefgh");

    // Stopped on the phone, and told why.
    like("d");
    await settle();

    expect(showLikeLimitReached).toHaveBeenCalledTimes(2);
    expect(mockMutate).toHaveBeenCalledTimes(4);
  });

  it("stays up when an older like or a dead connection answers later", async () => {
    const { answer, config, like } = openDeck();
    like("abc");
    await answer("c", limit());
    await answer("a", { remainingLikes: 1 });
    await answer("b", offline());

    expect(config().likeLimitResetAt).toBeDefined();
    expect(config().remainingLikes).toBe(0);
    expect(startLikeLimitLiveStatus).toHaveBeenCalledTimes(1);
    expect(endLikeLimitLiveStatus).not.toHaveBeenCalled();
  });
});

describe("a session that ends with swipes in the air", () => {
  it("goes to profile creation once", async () => {
    const { answer, deck, like } = openDeck();
    like("abc");
    await answer("b", new DogProfileRequiredError());
    await answer("a", new DogProfileRequiredError());
    await answer("c", offline());

    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith("/create-profile");
    expect(deck()).toBe("");
  });

  it("shows and writes nothing after logout, and the next one works", async () => {
    const { answer, like, store } = openDeck();
    like("abcd");
    await answer("a", match("a"));
    await answer("b", match("b"));
    store.dispatch(Actions.dogs.logout.logout());
    const loggedOut = store.getState();
    await answer("c", { ...match("c"), remainingLikes: 4 });
    await answer("d", limit());

    // The next person opens the deck: "b" was waiting for that, and is not theirs.
    store.dispatch(Actions.dogs.swipe.deckFocused());

    expect(store.getState()).toStrictEqual(loggedOut);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(showLikeLimitReached).not.toHaveBeenCalled();

    like("e");
    await answer("e", match("e"));

    expect(router.push).toHaveBeenLastCalledWith(matchScreen("e"));
  });
});
