import { runSaga } from "redux-saga";

import { prefetchOfferings } from "@/services/payments/prefetch-offerings";
import rootReducer, { Actions } from "@/store/reducers";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

import {
  applyLikeQuota,
  loadRemainingLikes,
  OFFERINGS_PREFETCH_AT,
  swipeUserRequest,
} from "./swipe";

const mockQuery = jest.fn();
const mockMutate = jest.fn();
let mockIsPremium = false;

jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { replace: jest.fn(), push: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => ({
    client: {
      swipe: {
        swipe: { mutate: mockMutate },
        remainingLikes: { query: mockQuery },
      },
    },
    match: { getAll: { invalidate: jest.fn() } },
  }),
}));
jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  getUnsafeIsPremium: () => mockIsPremium,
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
