import { getYearlySavingPercent } from "./saving-percent";

test("rounds the yearly saving down so the badge never overstates", () => {
  // 9.99 x 12 = 119.88, saving 58.31% against 49.99.
  expect(
    getYearlySavingPercent({ monthlyPrice: 9.99, yearlyPrice: 49.99 }),
  ).toBe(58);
  // 10 x 12 = 120, saving 58.33% against 50.
  expect(getYearlySavingPercent({ monthlyPrice: 10, yearlyPrice: 50 })).toBe(
    58,
  );
  expect(getYearlySavingPercent({ monthlyPrice: 10, yearlyPrice: 60 })).toBe(
    50,
  );
});

test("anchors on a year of monthly charges only, never weekly x52", () => {
  // The weekly price is not an input any more. Against a weekly x52 anchor
  // (4.99 x 52 = 259.48) the same yearly price would have read 80%.
  expect(
    getYearlySavingPercent({ monthlyPrice: 9.99, yearlyPrice: 49.99 }),
  ).toBe(58);
});

test("hides the badge without a monthly plan to compare against", () => {
  expect(
    getYearlySavingPercent({ monthlyPrice: undefined, yearlyPrice: 50 }),
  ).toBeUndefined();
});

test("hides the badge when there is nothing to save", () => {
  expect(
    getYearlySavingPercent({ monthlyPrice: 10, yearlyPrice: 120 }),
  ).toBeUndefined();
  expect(
    getYearlySavingPercent({ monthlyPrice: 10, yearlyPrice: 130 }),
  ).toBeUndefined();
  expect(
    getYearlySavingPercent({ monthlyPrice: 0, yearlyPrice: 50 }),
  ).toBeUndefined();
  expect(
    getYearlySavingPercent({ monthlyPrice: 10, yearlyPrice: undefined }),
  ).toBeUndefined();
});
