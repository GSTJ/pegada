import { partitionPlanPackages, sortPlanPackages } from "./sort-packages";

const planPackage = (packageType: string, price: number) => ({
  packageType,
  product: { price },
});

const yearly = planPackage("ANNUAL", 49.99);
const monthly = planPackage("MONTHLY", 9.99);
const weekly = planPackage("WEEKLY", 4.99);

test("sends an unknown package type to the end, highest price first", () => {
  const lifetime = planPackage("LIFETIME", 199.99);
  const custom = planPackage("CUSTOM", 24.99);

  expect(
    sortPlanPackages([custom, weekly, lifetime, yearly, monthly]),
  ).toStrictEqual([yearly, monthly, weekly, lifetime, custom]);
});

describe("partitionPlanPackages", () => {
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
});
