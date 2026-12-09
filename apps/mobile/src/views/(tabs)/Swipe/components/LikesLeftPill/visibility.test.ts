import {
  isLikesLeftUrgent,
  PILL_URGENT_AT,
  PILL_VISIBLE_AT,
  shouldShowLikesLeft,
} from "./visibility";

describe("shouldShowLikesLeft", () => {
  it.each([5, 4, 3, 2, 1, 0])("shows at %i likes left", (remaining) => {
    expect(shouldShowLikesLeft({ isPremium: false, remaining })).toBe(true);
  });

  it.each([6, 10, 25])(
    "stays hidden at %i, which is nowhere near",
    (remaining) => {
      expect(shouldShowLikesLeft({ isPremium: false, remaining })).toBe(false);
    },
  );

  it("never shows for premium, whatever the last count said", () => {
    expect(shouldShowLikesLeft({ isPremium: true, remaining: 2 })).toBe(false);
  });

  it("stays hidden until the server has answered, and for no limit", () => {
    expect(
      shouldShowLikesLeft({ isPremium: false, remaining: undefined }),
    ).toBe(false);
    expect(shouldShowLikesLeft({ isPremium: false, remaining: null })).toBe(
      false,
    );
  });

  it("pins the thresholds the product asked for", () => {
    expect(PILL_VISIBLE_AT).toBe(5);
    expect(PILL_URGENT_AT).toBe(3);
  });
});

describe("isLikesLeftUrgent", () => {
  it("is emphasized at 3 or fewer", () => {
    expect([5, 4].map(isLikesLeftUrgent)).toStrictEqual([false, false]);
    expect([3, 2, 1, 0].map(isLikesLeftUrgent)).toStrictEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
