import { partitionPlanPackages, sortPlanPackages } from "./sort-packages";

const planPackage = (packageType: string, price: number) => ({
  packageType,
  product: { price },
});

const yearly = planPackage("ANNUAL", 49.99);
const monthly = planPackage("MONTHLY", 9.99);
const weekly = planPackage("WEEKLY", 4.99);

test("puts yearly first, then monthly, then weekly", () => {
  expect(sortPlanPackages([weekly, monthly, yearly])).toStrictEqual([
    yearly,
    monthly,
    weekly,
  ]);
  expect(sortPlanPackages([monthly, weekly, yearly])).toStrictEqual([
    yearly,
    monthly,
    weekly,
  ]);
});

test("keeps the offering's own list untouched", () => {
  const offered = [weekly, monthly, yearly];
  sortPlanPackages(offered);
  expect(offered).toStrictEqual([weekly, monthly, yearly]);
});

test("sends an unknown package type to the end, highest price first", () => {
  const lifetime = planPackage("LIFETIME", 199.99);
  const custom = planPackage("CUSTOM", 24.99);

  expect(
    sortPlanPackages([custom, weekly, lifetime, yearly, monthly]),
  ).toStrictEqual([yearly, monthly, weekly, lifetime, custom]);
});

test("orders an offering that only has two plans", () => {
  expect(sortPlanPackages([weekly, yearly])).toStrictEqual([yearly, weekly]);
  expect(sortPlanPackages([monthly, yearly])).toStrictEqual([yearly, monthly]);
  expect(sortPlanPackages([weekly, monthly])).toStrictEqual([monthly, weekly]);
});

describe("partitionPlanPackages", () => {
  it("moves weekly under more plans when there is a yearly and a monthly plan", () => {
    expect(partitionPlanPackages([yearly, monthly, weekly])).toStrictEqual({
      more: [weekly],
      primary: [yearly, monthly],
    });
  });

  it("collapses weekly when only one lead plan exists", () => {
    expect(partitionPlanPackages([yearly, weekly])).toStrictEqual({
      more: [weekly],
      primary: [yearly],
    });
    expect(partitionPlanPackages([monthly, weekly])).toStrictEqual({
      more: [weekly],
      primary: [monthly],
    });
  });

  it("collapses lifetime and custom packages too, in list order", () => {
    const lifetime = planPackage("LIFETIME", 199.99);
    const custom = planPackage("CUSTOM", 24.99);

    expect(
      partitionPlanPackages([yearly, monthly, weekly, lifetime, custom]),
    ).toStrictEqual({
      more: [weekly, lifetime, custom],
      primary: [yearly, monthly],
    });
  });

  it("keeps a plan like six months up front", () => {
    const sixMonth = planPackage("SIX_MONTH", 29.99);

    expect(
      partitionPlanPackages([yearly, monthly, sixMonth, weekly]),
    ).toStrictEqual({
      more: [weekly],
      primary: [yearly, monthly, sixMonth],
    });
  });

  it("shows weekly normally when it is the only plan", () => {
    expect(partitionPlanPackages([weekly])).toStrictEqual({
      more: [],
      primary: [weekly],
    });
  });

  it("shows everything when there is no yearly or monthly plan to lead with", () => {
    const lifetime = planPackage("LIFETIME", 199.99);

    expect(partitionPlanPackages([weekly, lifetime])).toStrictEqual({
      more: [],
      primary: [weekly, lifetime],
    });
    expect(partitionPlanPackages([])).toStrictEqual({ more: [], primary: [] });
  });
});
