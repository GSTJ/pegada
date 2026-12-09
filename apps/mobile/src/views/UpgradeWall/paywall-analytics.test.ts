import {
  getPackageProperties,
  getSecondsOnScreen,
  getUpgradeProperties,
  isPaywallTrigger,
  resolvePaywallTrigger,
} from "./paywall-analytics";

const yearly = {
  product: {
    currencyCode: "USD",
    identifier: "premium_yearly",
    introPrice: null,
    price: 39.99,
    subscriptionPeriod: "P1Y",
  },
};

describe("resolvePaywallTrigger", () => {
  it.each([
    "like_limit",
    "swipe_back",
    "profile_plan",
    "likes_you",
    "new_match",
    "remove_ads",
    "onboarding",
    "other",
  ])("passes %s through", (trigger) => {
    expect(resolvePaywallTrigger(trigger)).toBe(trigger);
  });

  it("no longer knows ad_close, it is remove_ads now", () => {
    expect(resolvePaywallTrigger("ad_close")).toBe("other");
  });

  it("reads anything else as other", () => {
    expect(resolvePaywallTrigger(undefined)).toBe("other");
    expect(resolvePaywallTrigger("garbage")).toBe("other");
    expect(resolvePaywallTrigger(["like_limit"])).toBe("other");
    expect(isPaywallTrigger(42)).toBe(false);
  });
});

describe("getPackageProperties", () => {
  it("reads price, currency and period straight from the store product", () => {
    expect(getPackageProperties(yearly)).toStrictEqual({
      currency: "USD",
      package: "premium_yearly",
      period: "P1Y",
      price: 39.99,
      trial: false,
    });
  });

  it("is a trial only when the intro price is zero", () => {
    const withIntro = (price: number) =>
      getPackageProperties({
        product: { ...yearly.product, introPrice: { price } },
      }).trial;

    expect(withIntro(0)).toBe(true);
    expect(withIntro(0.99)).toBe(false);
  });

  it("reports a missing period as null instead of an empty string", () => {
    expect(
      getPackageProperties({
        product: { ...yearly.product, subscriptionPeriod: "" },
      }).period,
    ).toBeNull();
  });
});

describe("getUpgradeProperties", () => {
  it("carries the trigger and the plan", () => {
    expect(getUpgradeProperties(yearly, "likes_you")).toStrictEqual({
      currency: "USD",
      package: "premium_yearly",
      period: "P1Y",
      price: 39.99,
      trial: false,
      trigger: "likes_you",
    });
  });

  it("still carries the trigger when no plan is selected", () => {
    expect(getUpgradeProperties(undefined, "like_limit")).toStrictEqual({
      trigger: "like_limit",
    });
  });
});

describe("getSecondsOnScreen", () => {
  it("rounds to whole seconds and never goes negative", () => {
    expect(getSecondsOnScreen(1_000, 4_600)).toBe(4);
    expect(getSecondsOnScreen(5_000, 1_000)).toBe(0);
  });
});
