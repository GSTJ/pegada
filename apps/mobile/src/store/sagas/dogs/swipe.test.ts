import { produce } from "immer";
import { runSaga } from "redux-saga";

import rootReducer, { Actions } from "@/store/reducers";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

import { swipeUserRequest } from "./swipe";

const mockMutate = jest.fn();
const mockInvalidateReceived = jest.fn();
const mockInvalidateCount = jest.fn();
jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { replace: jest.fn(), push: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => ({
    client: { swipe: { swipe: { mutate: mockMutate } } },
    match: { getAll: { invalidate: jest.fn() } },
    likes: {
      received: { invalidate: mockInvalidateReceived },
      count: { invalidate: mockInvalidateCount },
    },
  }),
}));
jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  getUnsafeIsPremium: async () => true,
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
jest.mock<Record<string, unknown>>("@/i18n", () => ({
  t: (key: string) => key,
}));
jest.mock<Record<string, unknown>>(
  "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture",
  () => ({
    Swipe: { Dislike: "NOT_INTERESTED", Like: "INTERESTED" },
  }),
);

const state = { dogs: { config: { limit: 15 }, request: { data: [] } } };

const run = (swipeType: Swipe) =>
  runSaga(
    { dispatch: jest.fn(), getState: () => state },
    swipeUserRequest,
    Actions.dogs.swipe.request({ id: "target", swipeType }),
  ).toPromise();

test("refreshes the Likes tab after a swipe that went through", async () => {
  mockMutate.mockResolvedValue({});

  await run(Swipe.Like);

  expect(mockInvalidateReceived).toHaveBeenCalledTimes(1);
  expect(mockInvalidateCount).toHaveBeenCalledTimes(1);
});

test("leaves the Likes tab alone when the swipe failed", async () => {
  mockMutate.mockRejectedValue(new Error("network failed"));

  await run(Swipe.Dislike);

  expect(mockInvalidateReceived).not.toHaveBeenCalled();
  expect(mockInvalidateCount).not.toHaveBeenCalled();
});

const dog = (id: string) => ({ id }) as never;

// Copied rather than edited in place: the reducer's initial state is one shared
// object, and a test that writes to it leaks into the next.
const withDeck = (ids: string[], lastCardId?: string) =>
  produce(rootReducer(undefined, { type: "init" }), (draft) => {
    draft.dogs.request.data = ids.map(dog);
    draft.dogs.config.lastCardId = lastCardId;
  });

test("removeCard takes a dog off the deck by id", () => {
  const next = rootReducer(
    withDeck(["a", "b", "c"]),
    Actions.dogs.swipe.removeCard({ id: "b" }),
  );

  expect(next.dogs.request.data.map((card) => card.id)).toStrictEqual([
    "a",
    "c",
  ]);
});

test("removeCard forgets a go-back target that was that dog", () => {
  const next = rootReducer(
    withDeck(["a", "b"], "b"),
    Actions.dogs.swipe.removeCard({ id: "b" }),
  );

  expect(next.dogs.config.lastCardId).toBeUndefined();
});

test("removeCard leaves the deck alone for a dog that is not on it", () => {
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
