import { shouldShowLikesLeft } from "./visibility";

describe("shouldShowLikesLeft", () => {
  it.each([3, 0])("shows at %i likes left", (remaining) => {
    expect(shouldShowLikesLeft({ isPremium: false, remaining })).toBe(true);
  });

  it("stays hidden at 4, which is not close enough to matter", () => {
    expect(shouldShowLikesLeft({ isPremium: false, remaining: 4 })).toBe(false);
  });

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
});
