import { getDistanceBanner } from "./banner-state";

describe("getDistanceBanner", () => {
  it("says the area is new when the card is past 25 km and the supply is sparse", () => {
    expect(
      getDistanceBanner({
        city: "Ribeirão Preto",
        distance: 48.2,
        preferredRadiusKm: 25,
        reason: "sparse",
      }),
    ).toStrictEqual({
      kind: "nearest",
      distanceKm: 48.2,
      city: "Ribeirão Preto",
    });
  });

  it("only states the distance when the supply is not sparse", () => {
    for (const reason of [null, undefined, "filters"] as const) {
      expect(
        getDistanceBanner({
          city: "Ribeirão Preto",
          distance: 48.2,
          preferredRadiusKm: 25,
          reason,
        }),
      ).toStrictEqual({ kind: "beyond", distanceKm: 48.2, radiusKm: 25 });
    }
  });

  it("only states the distance when the card is inside 25 km, whatever the supply", () => {
    expect(
      getDistanceBanner({
        city: "X",
        distance: 20,
        preferredRadiusKm: 10,
        reason: "sparse",
      }),
    ).toStrictEqual({ kind: "beyond", distanceKm: 20, radiusKm: 10 });
  });

  it("stays away from cards inside the radius, edge included", () => {
    expect(
      getDistanceBanner({ city: "X", distance: 24.9, preferredRadiusKm: 25 }),
    ).toBeNull();
    expect(
      getDistanceBanner({ city: "X", distance: 25, preferredRadiusKm: 25 }),
    ).toBeNull();
  });
});
