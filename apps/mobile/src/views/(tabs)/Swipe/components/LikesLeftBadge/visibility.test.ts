import { LIKES_LEFT_VISIBLE_AT, shouldShowLikesLeft } from "./visibility";

describe("shouldShowLikesLeft", () => {
  it.each([3, 2, 1, 0])("shows at %i likes left", (remaining) => {
    expect(shouldShowLikesLeft({ isPremium: false, remaining })).toBe(true);
  });

  it.each([4, 5, 10, 25])(
    "stays hidden at %i, which is not close enough to matter",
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

  it("pins the threshold the product asked for", () => {
    expect(LIKES_LEFT_VISIBLE_AT).toBe(3);
  });
});
