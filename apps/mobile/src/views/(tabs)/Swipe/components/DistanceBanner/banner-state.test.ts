import { getDistanceBanner } from "./banner-state";

describe("getDistanceBanner", () => {
  it("states the real distance and the city when the card is past the radius", () => {
    expect(
      getDistanceBanner({
        city: "Ribeirão Preto",
        distance: 48.2,
        preferredRadiusKm: 25,
      }),
    ).toStrictEqual({ kind: "nearest", km: 48, city: "Ribeirão Preto" });
  });

  it("falls back to the distance alone without a city", () => {
    expect(
      getDistanceBanner({ city: null, distance: 48.2, preferredRadiusKm: 25 }),
    ).toStrictEqual({ kind: "upTo", km: 48 });
    expect(
      getDistanceBanner({ city: "", distance: 90, preferredRadiusKm: 25 }),
    ).toStrictEqual({ kind: "upTo", km: 90 });
  });

  it("stays away from cards inside the radius, edge included", () => {
    expect(
      getDistanceBanner({ city: "X", distance: 24.9, preferredRadiusKm: 25 }),
    ).toBeNull();
    expect(
      getDistanceBanner({ city: "X", distance: 25, preferredRadiusKm: 25 }),
    ).toBeNull();
  });

  it("has nothing to say when it cannot compare", () => {
    expect(
      getDistanceBanner({ city: "X", distance: null, preferredRadiusKm: 25 }),
    ).toBeNull();
    expect(
      getDistanceBanner({ city: "X", distance: 80, preferredRadiusKm: null }),
    ).toBeNull();
    expect(
      getDistanceBanner({
        city: "X",
        distance: undefined,
        preferredRadiusKm: undefined,
      }),
    ).toBeNull();
  });

  it("never rounds a far card down to zero", () => {
    expect(
      getDistanceBanner({ city: null, distance: 0.4, preferredRadiusKm: 0.2 }),
    ).toStrictEqual({ kind: "upTo", km: 1 });
  });
});
