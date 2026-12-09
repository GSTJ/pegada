import { getYearlySavingPercent } from "./saving-percent";

test("rounds the yearly saving down so the badge never overstates", () => {
  // 9.99 x 12 = 119.88, saving 58.31% against 49.99.
  expect(
    getYearlySavingPercent({
      monthlyPrice: 9.99,
      weeklyPrice: undefined,
      yearlyPrice: 49.99,
    }),
  ).toBe(58);
  // 10 x 12 = 120, saving 58.33% against 50.
  expect(
    getYearlySavingPercent({
      monthlyPrice: 10,
      weeklyPrice: undefined,
      yearlyPrice: 50,
    }),
  ).toBe(58);
  expect(
    getYearlySavingPercent({
      monthlyPrice: 10,
      weeklyPrice: undefined,
      yearlyPrice: 60,
    }),
  ).toBe(50);
});

test("falls back to a year of weekly charges when there is no monthly plan", () => {
  // 4.99 x 52 = 259.48, saving 80.73% against 49.99.
  expect(
    getYearlySavingPercent({
      monthlyPrice: undefined,
      weeklyPrice: 4.99,
      yearlyPrice: 49.99,
    }),
  ).toBe(80);
  // 5 x 52 = 260, saving 50% against 130.
  expect(
    getYearlySavingPercent({
      monthlyPrice: undefined,
      weeklyPrice: 5,
      yearlyPrice: 130,
    }),
  ).toBe(50);
});

test("shows the larger saving when the offering has both a monthly and a weekly plan", () => {
  // Against monthly 10 x 12 = 120 the saving is 50%, against weekly
  // 5 x 52 = 260 it is 76.9%. Both plans are real, so the larger one shows.
  expect(
    getYearlySavingPercent({
      monthlyPrice: 10,
      weeklyPrice: 5,
      yearlyPrice: 60,
    }),
  ).toBe(76);
  // 1.99 x 52 = 103.48 against 7.99 x 12 = 95.88: weekly is the pricier base.
  expect(
    getYearlySavingPercent({
      monthlyPrice: 7.99,
      weeklyPrice: 1.99,
      yearlyPrice: 39.99,
    }),
  ).toBe(61);
});

test("picks the monthly base when it is the larger valid one", () => {
  // Weekly 2 x 52 = 104 is cheaper than monthly 10 x 12 = 120.
  expect(
    getYearlySavingPercent({
      monthlyPrice: 10,
      weeklyPrice: 2,
      yearlyPrice: 60,
    }),
  ).toBe(50);
});

test("ignores a base the yearly plan does not beat", () => {
  // Yearly 110 beats monthly 120 (8%) but not weekly 2 x 52 = 104.
  expect(
    getYearlySavingPercent({
      monthlyPrice: 10,
      weeklyPrice: 2,
      yearlyPrice: 110,
    }),
  ).toBe(8);
});

test("hides the badge when there is nothing to save", () => {
  expect(
    getYearlySavingPercent({
      monthlyPrice: 10,
      weeklyPrice: undefined,
      yearlyPrice: 120,
    }),
  ).toBeUndefined();
  expect(
    getYearlySavingPercent({
      monthlyPrice: 10,
      weeklyPrice: undefined,
      yearlyPrice: 130,
    }),
  ).toBeUndefined();
  expect(
    getYearlySavingPercent({
      monthlyPrice: undefined,
      weeklyPrice: 2,
      yearlyPrice: 104,
    }),
  ).toBeUndefined();
  expect(
    getYearlySavingPercent({
      monthlyPrice: 0,
      weeklyPrice: undefined,
      yearlyPrice: 50,
    }),
  ).toBeUndefined();
  expect(
    getYearlySavingPercent({
      monthlyPrice: undefined,
      weeklyPrice: undefined,
      yearlyPrice: 50,
    }),
  ).toBeUndefined();
  expect(
    getYearlySavingPercent({
      monthlyPrice: 10,
      weeklyPrice: undefined,
      yearlyPrice: undefined,
    }),
  ).toBeUndefined();
});
