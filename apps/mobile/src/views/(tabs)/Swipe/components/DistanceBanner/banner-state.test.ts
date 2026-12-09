import { getDistanceBanner, isPastRadius } from "./banner-state";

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

  it("falls back to the distance alone without a city", () => {
    expect(
      getDistanceBanner({
        city: null,
        distance: 48.2,
        preferredRadiusKm: 25,
        reason: "sparse",
      }),
    ).toStrictEqual({ kind: "beyond", distanceKm: 48.2, radiusKm: 25 });
    expect(
      getDistanceBanner({ city: "", distance: 90, preferredRadiusKm: 25 }),
    ).toStrictEqual({ kind: "beyond", distanceKm: 90, radiusKm: 25 });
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

  it("hands the card's own distance over unrounded", () => {
    expect(
      getDistanceBanner({ city: null, distance: 0.4, preferredRadiusKm: 0.2 }),
    ).toStrictEqual({ kind: "beyond", distanceKm: 0.4, radiusKm: 0.2 });
  });
});

describe("isPastRadius", () => {
  it("is true only for a card farther than the radius", () => {
    expect(isPastRadius({ distance: 12, preferredRadiusKm: 10 })).toBe(true);
    expect(isPastRadius({ distance: 10, preferredRadiusKm: 10 })).toBe(false);
    expect(isPastRadius({ distance: 3, preferredRadiusKm: 10 })).toBe(false);
  });

  it("is never true without both numbers", () => {
    expect(isPastRadius({ distance: null, preferredRadiusKm: 10 })).toBe(false);
    expect(isPastRadius({ distance: 12, preferredRadiusKm: undefined })).toBe(
      false,
    );
  });
});
