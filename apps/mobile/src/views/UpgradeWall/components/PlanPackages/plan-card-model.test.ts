import {
  getPeriodDetails,
  getPeriodLabelKey,
  getPlanCardPricing,
  getTrialLabelKey,
  getTrialLength,
} from "./plan-card-model";

describe("getPeriodDetails", () => {
  it.each([
    ["P1W", { periodUnit: "W", periodValue: 1 }],
    ["P1M", { periodUnit: "M", periodValue: 1 }],
    ["P3M", { periodUnit: "M", periodValue: 3 }],
    ["P6M", { periodUnit: "M", periodValue: 6 }],
    ["P1Y", { periodUnit: "Y", periodValue: 1 }],
    ["P7D", { periodUnit: "D", periodValue: 7 }],
  ])("reads %s", (period, expected) => {
    expect(getPeriodDetails(period)).toStrictEqual(expected);
  });

  it.each(["", "garbage", "P", "P0M", "P1Y6M", "p1m", " P1M", "PT1H"])(
    "returns null for %j instead of throwing",
    (period) => {
      expect(getPeriodDetails(period)).toBeNull();
    },
  );

  it("returns null for a missing period", () => {
    expect(getPeriodDetails(undefined)).toBeNull();
    expect(getPeriodDetails(null)).toBeNull();
  });
});

describe("getPeriodLabelKey", () => {
  it("a single unit reuses the short unit key", () => {
    expect(
      getPeriodLabelKey({ periodUnit: "M", periodValue: 1 }),
    ).toStrictEqual({
      key: "plans.M",
      params: {},
    });
    expect(
      getPeriodLabelKey({ periodUnit: "Y", periodValue: 1 }),
    ).toStrictEqual({
      key: "plans.Y",
      params: {},
    });
  });

  it("a multi-unit period carries its length, so P6M is not read as /mo", () => {
    expect(
      getPeriodLabelKey({ periodUnit: "M", periodValue: 6 }),
    ).toStrictEqual({
      key: "plans.period.multiple.M",
      params: { value: 6 },
    });
  });
});

const yearlyProduct = {
  price: 39.99,
  pricePerMonthString: "$3.33",
  pricePerWeekString: "$0.77",
  priceString: "$39.99",
  subscriptionPeriod: "P1Y",
};

describe("getPlanCardPricing", () => {
  it("leads annual with the store's per-week price and the real charge below", () => {
    expect(getPlanCardPricing("ANNUAL", yearlyProduct)).toStrictEqual({
      billed: { key: "plans.card.billedYearly", params: { price: "$39.99" } },
      price: "$0.77",
      suffix: { key: "plans.W", params: {} },
    });
  });

  it("falls back to the per-month price when the store has no per-week string", () => {
    expect(
      getPlanCardPricing("ANNUAL", {
        ...yearlyProduct,
        pricePerWeekString: null,
      }),
    ).toStrictEqual({
      billed: { key: "plans.card.billedYearly", params: { price: "$39.99" } },
      price: "$3.33",
      suffix: { key: "plans.M", params: {} },
    });
  });

  it("shows the plain price when annual has neither conversion", () => {
    expect(
      getPlanCardPricing("ANNUAL", {
        ...yearlyProduct,
        pricePerMonthString: null,
        pricePerWeekString: undefined,
      }),
    ).toStrictEqual({ billed: null, price: "$39.99", suffix: null });
  });

  it("quotes monthly and weekly as the amount charged, with no conversion", () => {
    expect(
      getPlanCardPricing("MONTHLY", {
        price: 7.99,
        pricePerWeekString: "$1.85",
        priceString: "$7.99",
        subscriptionPeriod: "P1M",
      }),
    ).toStrictEqual({
      billed: null,
      price: "$7.99",
      suffix: { key: "plans.M", params: {} },
    });
    expect(
      getPlanCardPricing("WEEKLY", {
        price: 1.99,
        pricePerMonthString: "$8.62",
        priceString: "$1.99",
        subscriptionPeriod: "P1W",
      }),
    ).toStrictEqual({
      billed: null,
      price: "$1.99",
      suffix: { key: "plans.W", params: {} },
    });
  });

  it("uses the store formatting untouched, whatever the currency", () => {
    expect(
      getPlanCardPricing("ANNUAL", {
        price: 119.9,
        pricePerWeekString: "R$ 2,31",
        priceString: "R$ 119,90",
        subscriptionPeriod: "P1Y",
      }).price,
    ).toBe("R$ 2,31");
  });

  it("gives any other package its own period, or none when it is unreadable", () => {
    expect(
      getPlanCardPricing("SIX_MONTH", {
        price: 29.99,
        priceString: "$29.99",
        subscriptionPeriod: "P6M",
      }),
    ).toStrictEqual({
      billed: null,
      price: "$29.99",
      suffix: { key: "plans.period.multiple.M", params: { value: 6 } },
    });
    expect(
      getPlanCardPricing("LIFETIME", {
        price: 99,
        priceString: "$99.00",
        subscriptionPeriod: "",
      }),
    ).toStrictEqual({ billed: null, price: "$99.00", suffix: null });
  });
});

describe("getTrialLength", () => {
  const intro = (
    periodUnit: string,
    periodNumberOfUnits: number,
    extra: Record<string, unknown> = {},
  ) => ({ cycles: 1, periodNumberOfUnits, periodUnit, price: 0, ...extra });

  it("reads a free week as 7 days", () => {
    expect(getTrialLength(intro("WEEK", 1))).toStrictEqual({
      count: 7,
      unit: "days",
    });
    expect(getTrialLength(intro("DAY", 7))).toStrictEqual({
      count: 7,
      unit: "days",
    });
  });

  it("multiplies by the number of cycles", () => {
    expect(getTrialLength(intro("DAY", 3, { cycles: 2 }))).toStrictEqual({
      count: 6,
      unit: "days",
    });
  });

  it("keeps a free month as a month instead of guessing 30 days", () => {
    expect(getTrialLength(intro("MONTH", 1))).toStrictEqual({
      count: 1,
      unit: "months",
    });
  });

  it("is not a trial unless the intro price is exactly zero", () => {
    expect(getTrialLength(null)).toBeNull();
    expect(getTrialLength(undefined)).toBeNull();
    expect(getTrialLength(intro("WEEK", 1, { price: 0.99 }))).toBeNull();
  });

  it("gives no badge for an intro offer it cannot describe", () => {
    expect(getTrialLength(intro("YEAR", 1))).toBeNull();
    expect(getTrialLength(intro("UNKNOWN", 1))).toBeNull();
    expect(getTrialLength(intro("DAY", 0))).toBeNull();
    expect(getTrialLength(intro("DAY", 3, { cycles: 0 }))).toBeNull();
    expect(getTrialLength({ price: 0, periodUnit: "DAY" })).toBeNull();
  });
});

describe("getTrialLabelKey", () => {
  it("picks the day or month key", () => {
    expect(getTrialLabelKey({ count: 7, unit: "days" })).toBe(
      "plans.card.trialDays",
    );
    expect(getTrialLabelKey({ count: 1, unit: "months" })).toBe(
      "plans.card.trialMonths",
    );
  });
});
