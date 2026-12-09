import { getPurchaseLabels, getTrialDays } from "./paywall-cta";

const freeWeek = {
  cycles: 1,
  periodNumberOfUnits: 1,
  periodUnit: "WEEK",
  price: 0,
};

describe("getTrialDays", () => {
  it("promises the trial only to an eligible user", () => {
    expect(getTrialDays(freeWeek, true)).toBe(7);
    expect(getTrialDays(freeWeek, false)).toBeNull();
  });

  it("does not call a discounted intro price a trial", () => {
    expect(getTrialDays({ ...freeWeek, price: 0.99 }, true)).toBeNull();
  });

  it("has nothing to promise without an intro offer", () => {
    expect(getTrialDays(null, true)).toBeNull();
    expect(getTrialDays(undefined, true)).toBeNull();
  });

  it("leaves a month-long trial out, since the timeline counts days", () => {
    expect(getTrialDays({ ...freeWeek, periodUnit: "MONTH" }, true)).toBeNull();
  });
});

describe("getPurchaseLabels", () => {
  it("sells the trial and states the price charged after it", () => {
    const labels = getPurchaseLabels({
      periodSuffix: "/yr",
      price: "$39.99",
      trialDays: 7,
    });

    expect(labels.cta).toStrictEqual({
      key: "plans.upgradeWall.cta.trial",
      params: { count: 7 },
    });
    expect(labels.priceLine.key).toBe("plans.upgradeWall.priceLine.trial");
    expect(labels.priceLine.params).toStrictEqual({
      count: 7,
      period: "/yr",
      price: "$39.99",
    });
  });

  it("falls back to the plain price without a trial", () => {
    const labels = getPurchaseLabels({
      periodSuffix: "/mo",
      price: "$7.99",
      trialDays: null,
    });

    expect(labels.cta.key).toBe("plans.upgradeWall.cta.continue");
    expect(labels.cta.params).toStrictEqual({ period: "/mo", price: "$7.99" });
    expect(labels.priceLine.key).toBe(
      "plans.upgradeWall.priceLine.cancelAnytime",
    );
  });
});
