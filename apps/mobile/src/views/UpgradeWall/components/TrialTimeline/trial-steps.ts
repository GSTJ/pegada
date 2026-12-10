export type TrialStep = {
  /** Where the step sits on the timeline, in days from today. */
  day: number;
  key: "charged" | "reminder" | "today";
};

/**
 * The three steps of a trial: access today, a reminder two days before the
 * charge, and the charge itself. A trial too short to fit a reminder before
 * the charge (under three days) skips that step rather than inventing one.
 */
export const getTrialSteps = (trialDays: number): TrialStep[] => {
  const steps: TrialStep[] = [{ day: 0, key: "today" }];

  if (trialDays >= 3) steps.push({ day: trialDays - 2, key: "reminder" });

  steps.push({ day: trialDays, key: "charged" });

  return steps;
};
