import rootReducer, { Actions } from "@/store/reducers";
import { getRemainingLikes } from "@/store/selectors";

const initial = rootReducer(undefined, { type: "@@INIT" });

describe("remaining likes", () => {
  it("starts unknown, which the pill treats as nothing to show", () => {
    expect(getRemainingLikes(initial)).toBeUndefined();
  });

  it("takes the count the server sent", () => {
    const state = rootReducer(
      initial,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 4 }),
    );

    expect(getRemainingLikes(state)).toBe(4);
  });

  it("keeps null for a user with no limit apart from not knowing yet", () => {
    const state = rootReducer(
      initial,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: null }),
    );

    expect(getRemainingLikes(state)).toBeNull();
  });

  it("drops to zero when the server refuses a like for the limit", () => {
    const counted = rootReducer(
      initial,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 1 }),
    );

    const resetAt = new Date(Date.now() + 60_000);
    const refused = Actions.dogs.swipe.failure({
      likeLimit: 10,
      likeLimitResetAt: resetAt,
    });
    const state = rootReducer(counted, refused);

    expect(getRemainingLikes(state)).toBe(0);
  });

  it("leaves the count alone when a swipe fails for another reason", () => {
    const counted = rootReducer(
      initial,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 3 }),
    );

    const state = rootReducer(counted, Actions.dogs.swipe.failure({}));

    expect(getRemainingLikes(state)).toBe(3);
  });

  it("survives a deck refetch, which is not a new day", () => {
    const counted = rootReducer(
      initial,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 2 }),
    );

    const state = rootReducer(counted, Actions.dogs.list.refetch());

    expect(getRemainingLikes(state)).toBe(2);
    expect(state.dogs.request.data).toStrictEqual([]);
    expect(state.dogs.config.likeLimitResetAt).toBeUndefined();
  });

  it("is forgotten on logout", () => {
    const counted = rootReducer(
      initial,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 2 }),
    );

    const state = rootReducer(counted, Actions.dogs.logout.logout());

    expect(getRemainingLikes(state)).toBeUndefined();
  });
});

describe("deck meta", () => {
  const meta = {
    city: "Ribeirão Preto",
    farthestServedKm: 48,
    preferredRadiusKm: 25,
    reason: "sparse" as const,
    supply: { within10km: 1, within25km: 3, within50km: 4 },
  };

  it("keeps what the server said about the last page", () => {
    const state = rootReducer(
      initial,
      Actions.dogs.list.success({ dogs: [], hasMore: false, meta }),
    );

    expect(state.dogs.config.deckMeta).toStrictEqual(meta);
  });

  it("is replaced by the next page and dropped on a refetch", () => {
    const loaded = rootReducer(
      initial,
      Actions.dogs.list.success({ dogs: [], hasMore: false, meta }),
    );
    const next = rootReducer(
      loaded,
      Actions.dogs.list.success({
        dogs: [],
        hasMore: false,
        meta: { ...meta, reason: null, supply: null },
      }),
    );

    expect(next.dogs.config.deckMeta?.reason).toBeNull();
    expect(
      rootReducer(next, Actions.dogs.list.refetch()).dogs.config.deckMeta,
    ).toBeUndefined();
  });
});
