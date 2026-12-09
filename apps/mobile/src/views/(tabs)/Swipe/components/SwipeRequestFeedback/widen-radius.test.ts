import { getWidenedRadiusKm, hasAttributePreferences } from "./widen-radius";

describe("getWidenedRadiusKm", () => {
  it.each([
    [10, 25],
    [25, 50],
    [40, 50],
    [50, 100],
    [99, 100],
    [100, 300],
    [250, 300],
  ])("moves a %i km radius to %i km", (preferredRadiusKm, next) => {
    expect(
      getWidenedRadiusKm({ preferredRadiusKm, reachedAnywhere: false }),
    ).toBe(next);
  });

  it("has no step past the widest one", () => {
    expect(
      getWidenedRadiusKm({ preferredRadiusKm: 300, reachedAnywhere: false }),
    ).toBeNull();
  });

  it("offers nothing to someone with no radius", () => {
    expect(
      getWidenedRadiusKm({ preferredRadiusKm: null, reachedAnywhere: false }),
    ).toBeNull();
    expect(
      getWidenedRadiusKm({
        preferredRadiusKm: undefined,
        reachedAnywhere: undefined,
      }),
    ).toBeNull();
  });

  it("offers nothing once the deck already went everywhere", () => {
    expect(
      getWidenedRadiusKm({ preferredRadiusKm: 25, reachedAnywhere: true }),
    ).toBeNull();
  });
});

describe("hasAttributePreferences", () => {
  it.each([
    { preferredBreedId: "breed-1" },
    { preferredColor: "BLACK" },
    { preferredSize: "SMALL" },
    { preferredMinAge: 2 },
    { preferredMaxAge: 8 },
  ])("is true for %j", (dog) => {
    expect(hasAttributePreferences(dog)).toBe(true);
  });

  it("is false when only the distance is set, or nothing is", () => {
    expect(hasAttributePreferences({})).toBe(false);
    expect(hasAttributePreferences(null)).toBe(false);
    expect(hasAttributePreferences(undefined)).toBe(false);
    expect(
      hasAttributePreferences({ preferredBreedId: null, preferredColor: null }),
    ).toBe(false);
  });
});
