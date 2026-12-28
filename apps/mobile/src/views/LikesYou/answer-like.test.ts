import { router } from "expo-router";

import { LikeLimitReachedError } from "@pegada/shared/errors/errors";

import { showLikeLimitReached } from "@/components/LikeLimitReached";
import { sendError } from "@/services/error-tracking";
import { store } from "@/store";
import { Actions } from "@/store/reducers";
import { SceneName } from "@/types/scene-name";

import { answerLike, leaveProfile } from "./answer-like";
import { LIKES_COUNT_INPUT } from "./use-likes-received";

const mockMutate = jest.fn();
const mockSetInfiniteData = jest.fn();
const mockSetCountData = jest.fn();
const mockInvalidate = {
  received: jest.fn(),
  count: jest.fn(),
  matches: jest.fn(),
};

jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/store", () => ({
  store: { dispatch: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/contexts/trpc-provider", () => ({
  api: {},
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => ({
    client: { swipe: { swipe: { mutate: mockMutate } } },
    likes: {
      received: {
        setInfiniteData: mockSetInfiniteData,
        invalidate: mockInvalidate.received,
      },
      count: {
        setData: mockSetCountData,
        invalidate: mockInvalidate.count,
      },
    },
    match: { getAll: { invalidate: mockInvalidate.matches } },
  }),
}));
jest.mock<Record<string, unknown>>("@/components/LikeLimitReached", () => ({
  showLikeLimitReached: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));
jest.mock<Record<string, unknown>>("react-native", () => ({
  Alert: { alert: jest.fn() },
}));
jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const LIKE = "INTERESTED" as never;
const PASS = "NOT_INTERESTED" as never;

/** Everything the screen can see happen, in the order it happened. */
const trackNavigation = () => {
  const calls: string[] = [];
  const record = (name: string) => () => {
    calls.push(name);
  };
  jest.mocked(router.back).mockImplementation(record("back"));
  jest.mocked(router.push).mockImplementation(record("push"));
  return calls;
};

describe("answering from the Likes tab", () => {
  it("takes the dog off the list, the badge and the deck", async () => {
    mockMutate.mockResolvedValue({});

    await expect(answerLike({ id: "rex" }, PASS)).resolves.toBe("answered");

    expect(mockMutate).toHaveBeenCalledWith({ id: "rex", swipeType: PASS });
    expect(mockSetInfiniteData).toHaveBeenCalledTimes(1);
    // The same input the badge polls with, or it would patch another entry.
    expect(mockSetCountData).toHaveBeenCalledWith(
      LIKES_COUNT_INPUT,
      expect.any(Function),
    );
    expect(mockInvalidate.received).toHaveBeenCalled();
    expect(mockInvalidate.count).toHaveBeenCalled();
    expect(store.dispatch).toHaveBeenCalledWith(
      Actions.dogs.swipe.removeCard({ id: "rex" }),
    );
  });

  it("shows the new match on a like back", async () => {
    const calls = trackNavigation();
    mockMutate.mockResolvedValue({ match: { id: "match-1" } });

    await answerLike({ id: "rex" }, LIKE);

    expect(router.push).toHaveBeenCalledWith({
      pathname: SceneName.NewMatch,
      params: { matchDogId: "rex", matchId: "match-1" },
    });
    expect(mockInvalidate.matches).toHaveBeenCalled();
    expect(calls).toStrictEqual(["push"]);
  });

  it("shows nothing when the answer was not a match", async () => {
    mockMutate.mockResolvedValue({});

    await answerLike({ id: "rex" }, LIKE);

    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("answering from a profile opened out of the Likes tab", () => {
  it("closes the profile first, then shows the match, so back cannot pop it", async () => {
    const calls = trackNavigation();
    mockMutate.mockResolvedValue({ match: { id: "match-1" } });

    await answerLike({ id: "rex" }, LIKE, { onAnswered: leaveProfile });

    expect(calls).toStrictEqual(["back", "push"]);
  });

  it("just closes the profile on a pass", async () => {
    const calls = trackNavigation();
    mockMutate.mockResolvedValue({});

    await answerLike({ id: "rex" }, PASS, { onAnswered: leaveProfile });

    expect(calls).toStrictEqual(["back"]);
  });

  it("stays on the profile when the answer failed", async () => {
    const calls = trackNavigation();
    mockMutate.mockRejectedValue(new Error("network failed"));

    await expect(
      answerLike({ id: "rex" }, LIKE, { onAnswered: leaveProfile }),
    ).resolves.toBe("failed");

    expect(calls).toStrictEqual([]);
    expect(sendError).toHaveBeenCalled();
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(mockSetInfiniteData).not.toHaveBeenCalled();
  });

  it("stays on the profile and says so when the free limit is hit", async () => {
    const calls = trackNavigation();
    const likeLimitResetAt = new Date(Date.now() + 60_000);
    mockMutate.mockRejectedValue(
      new LikeLimitReachedError({ likeLimit: 20, likeLimitResetAt }),
    );

    await expect(
      answerLike({ id: "rex" }, LIKE, { onAnswered: leaveProfile }),
    ).resolves.toBe("limit");

    expect(calls).toStrictEqual([]);
    expect(showLikeLimitReached).toHaveBeenCalledWith({
      likeLimit: 20,
      likeLimitResetAt,
    });
  });
});
