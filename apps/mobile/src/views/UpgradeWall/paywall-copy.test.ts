import {
  getCopyBucket,
  getCopyKeys,
  getCopyOverride,
  interpolateCopy,
} from "./paywall-copy";

describe("getCopyBucket", () => {
  it.each([
    "like_limit",
    "swipe_back",
    "likes_you",
    "new_match",
    "onboarding",
    "remove_ads",
  ])("gives %s its own copy", (trigger) => {
    expect(getCopyBucket(trigger)).toBe(trigger);
  });

  it("points every bucket at its own keys", () => {
    expect(getCopyKeys("like_limit").headline).toBe(
      "plans.upgradeWall.byTrigger.like_limit.headline",
    );
    expect(getCopyKeys("other").subtitle).toBe(
      "plans.upgradeWall.byTrigger.default.subtitle",
    );
  });
});

describe("getCopyOverride", () => {
  const metadata = {
    copy: {
      like_limit: {
        "pt-BR": { headline: "Sem limite hoje", subtitle: "Só hoje" },
        en: { headline: "No limit today" },
        pt: { headline: "Base pt" },
      },
    },
  };

  it("reads the exact language first", () => {
    expect(getCopyOverride(metadata, "like_limit", "pt-BR")).toStrictEqual({
      headline: "Sem limite hoje",
      subtitle: "Só hoje",
    });
  });

  it("falls back to the base language", () => {
    expect(getCopyOverride(metadata, "like_limit", "pt-PT")).toStrictEqual({
      headline: "Base pt",
      subtitle: undefined,
    });
  });

  it("ignores missing, empty and malformed metadata", () => {
    expect(getCopyOverride(undefined, "like_limit", "en")).toStrictEqual({});
    expect(getCopyOverride({}, "like_limit", "en")).toStrictEqual({});
    expect(getCopyOverride({ copy: "x" }, "like_limit", "en")).toStrictEqual(
      {},
    );
    expect(getCopyOverride(metadata, "swipe_back", "en")).toStrictEqual({});
    expect(
      getCopyOverride(
        { copy: { like_limit: { en: { headline: "  ", subtitle: 3 } } } },
        "like_limit",
        "en",
      ),
    ).toStrictEqual({ headline: undefined, subtitle: undefined });
  });
});

describe("interpolateCopy", () => {
  it("fills the same params the i18n copy gets", () => {
    expect(
      interpolateCopy("Get more matches for {{name}}", { name: "Rex" }),
    ).toBe("Get more matches for Rex");
    expect(interpolateCopy("{{ name }} and {{name}}", { name: "Rex" })).toBe(
      "Rex and Rex",
    );
  });

  it("leaves unknown placeholders alone and passes undefined through", () => {
    expect(interpolateCopy("Hi {{other}}", { name: "Rex" })).toBe(
      "Hi {{other}}",
    );
    expect(interpolateCopy(undefined, { name: "Rex" })).toBeUndefined();
  });
});
