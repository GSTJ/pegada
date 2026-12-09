import { getPeriodDetails, getPeriodLabelKey } from "./plan-card-model";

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
    expect(getPeriodLabelKey({ periodUnit: "M", periodValue: 1 })).toStrictEqual({
      key: "plans.M",
      params: {},
    });
    expect(getPeriodLabelKey({ periodUnit: "Y", periodValue: 1 })).toStrictEqual({
      key: "plans.Y",
      params: {},
    });
  });

  it("a multi-unit period carries its length, so P6M is not read as /mo", () => {
    expect(getPeriodLabelKey({ periodUnit: "M", periodValue: 6 })).toStrictEqual({
      key: "plans.period.multiple.M",
      params: { value: 6 },
    });
  });
});
