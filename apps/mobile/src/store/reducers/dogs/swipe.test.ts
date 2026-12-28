import type { SwipeDog } from "./swipe";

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
    reachedAnywhere: false,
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

describe("the rewind", () => {
  const dog = (id: string) => ({ id }) as never;

  const withCards = (ids: string[]) => ({
    ...initial,
    dogs: {
      ...initial.dogs,
      request: { ...initial.dogs.request, data: ids.map(dog) },
    },
  });

  const swiped = (id: string) =>
    rootReducer(
      withCards(["dog-1", "dog-2"]),
      Actions.dogs.swipe.request({ id, swipeType: "INTERESTED" as never }),
    );

  it("marks the swipe as pending until it succeeds", () => {
    const pending = swiped("dog-1");

    expect(pending.dogs.config.pendingSwipeId).toBe("dog-1");

    const settled = rootReducer(
      pending,
      Actions.dogs.swipe.success({ id: "dog-1" }),
    );

    expect(settled.dogs.config.pendingSwipeId).toBeUndefined();
  });

  it("clears the pending swipe when it fails", () => {
    const failed = rootReducer(
      swiped("dog-1"),
      Actions.dogs.swipe.failure({ id: "dog-1" }),
    );

    expect(failed.dogs.config.pendingSwipeId).toBeUndefined();
    expect(failed.dogs.config.lastCardId).toBeUndefined();
  });

  it("restores the card the server undid", () => {
    const state = rootReducer(
      swiped("dog-1"),
      Actions.dogs.swipe.swipeBack({ id: "dog-1" }),
    );

    expect(state.dogs.config.lastCardId).toBeUndefined();
  });

  it("ignores an answer for a card that is no longer the last one swiped", () => {
    const twice = rootReducer(
      swiped("dog-1"),
      Actions.dogs.swipe.request({
        id: "dog-2",
        swipeType: "INTERESTED" as never,
      }),
    );

    const state = rootReducer(
      twice,
      Actions.dogs.swipe.swipeBack({ id: "dog-1" }),
    );

    expect(state.dogs.config.lastCardId).toBe("dog-2");
  });

  it("drops the card for good when the server refuses to undo it", () => {
    const state = rootReducer(
      swiped("dog-1"),
      Actions.dogs.swipe.swipeBackRefused({ id: "dog-1" }),
    );

    expect(state.dogs.config.lastCardId).toBeUndefined();
    expect(state.dogs.request.data.map(({ id }) => id)).toStrictEqual([
      "dog-2",
    ]);
  });

  it("ignores a refusal for a card that is no longer the last one swiped", () => {
    const state = rootReducer(
      swiped("dog-2"),
      Actions.dogs.swipe.swipeBackRefused({ id: "dog-1" }),
    );

    expect(state.dogs.config.lastCardId).toBe("dog-2");
    expect(state.dogs.request.data).toHaveLength(2);
  });
});

describe("remaining likes ordering", () => {
  it("does not let an older read overwrite a newer one", () => {
    const newer = rootReducer(
      initial,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 3, seq: 5 }),
    );

    const state = rootReducer(
      newer,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 4, seq: 4 }),
    );

    expect(getRemainingLikes(state)).toBe(3);
  });

  it("takes the newest read, and one with no number at all", () => {
    const first = rootReducer(
      initial,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 3, seq: 5 }),
    );
    const second = rootReducer(
      first,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 2, seq: 6 }),
    );
    const third = rootReducer(
      second,
      Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes: 3 }),
    );

    expect(getRemainingLikes(second)).toBe(2);
    expect(getRemainingLikes(third)).toBe(3);
  });
});

describe("cards from the last session", () => {
  const dogs = (...ids: string[]) =>
    ids.map((id) => ({ id, images: [] })) as unknown as SwipeDog[];
  const ids = (state: typeof initial) =>
    state.dogs.request.data.map((dog) => dog.id);
  const restored = rootReducer(
    initial,
    Actions.dogs.list.restore({ dogs: dogs("a", "b", "c") }),
  );

  it("stay up for the swipe screen's first request only", () => {
    const refreshing = rootReducer(restored, Actions.dogs.list.refetch());
    expect(ids(refreshing)).toStrictEqual(["a", "b", "c"]);

    // A filter changed before the first answer: none of them may be right now.
    const changed = rootReducer(refreshing, Actions.dogs.list.refetch());
    expect(ids(changed)).toStrictEqual([]);
  });

  it("never take the place of a deck the server already sent", () => {
    const loaded = rootReducer(
      initial,
      Actions.dogs.list.success({ dogs: dogs("x"), hasMore: true }),
    );

    const late = Actions.dogs.list.restore({ dogs: dogs("a") });

    expect(rootReducer(loaded, late)).toStrictEqual(loaded);
  });
});
