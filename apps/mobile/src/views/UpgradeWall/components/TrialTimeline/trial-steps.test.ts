import { getTrialSteps } from "./trial-steps";

test("a 7 day trial reminds on day 5 and charges on day 7", () => {
  expect(getTrialSteps(7)).toStrictEqual([
    { day: 0, key: "today" },
    { day: 5, key: "reminder" },
    { day: 7, key: "charged" },
  ]);
});

test("a trial too short for a reminder skips that step", () => {
  expect(getTrialSteps(2).map((step) => step.key)).toStrictEqual([
    "today",
    "charged",
  ]);
  expect(getTrialSteps(3).map((step) => step.key)).toStrictEqual([
    "today",
    "reminder",
    "charged",
  ]);
});
