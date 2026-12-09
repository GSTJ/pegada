import { getWidenedRadiusKm } from "./widen-radius";

describe("getWidenedRadiusKm", () => {
  it.each([
    [10, 25],
    [25, 50],
    [40, 50],
    [50, 100],
    [99, 100],
    [100, 300],
    [250, 300],
  ])("moves a %i km radius to %i km", (current, next) => {
    expect(getWidenedRadiusKm(current)).toBe(next);
  });

  it("has no step past the widest one", () => {
    expect(getWidenedRadiusKm(300)).toBeNull();
  });

  it("offers nothing to someone with no radius", () => {
    expect(getWidenedRadiusKm(null)).toBeNull();
    expect(getWidenedRadiusKm(undefined)).toBeNull();
  });
});
