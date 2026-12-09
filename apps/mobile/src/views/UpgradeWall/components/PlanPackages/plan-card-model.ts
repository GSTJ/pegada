export type PeriodUnit = "D" | "W" | "M" | "Y";

export type PeriodDetails = {
  periodUnit: PeriodUnit;
  periodValue: number;
};

const PERIOD_PATTERN = /^P(\d+)(D|W|M|Y)$/;

/**
 * Reads an ISO 8601 billing period such as `P1M`. Returns null for anything
 * else (empty, missing, a compound like `P1Y6M`, a zero length), because the
 * store hands this over as a plain string and a paywall must never crash on it.
 * Callers show the price without a period suffix when this is null.
 */
export const getPeriodDetails = (
  period: string | null | undefined,
): PeriodDetails | null => {
  const [, num, unit] = period?.match(PERIOD_PATTERN) ?? [];

  if (!num || !unit) return null;

  const periodValue = Math.trunc(Number(num));

  if (!Number.isFinite(periodValue) || periodValue < 1) return null;

  return { periodUnit: unit as PeriodUnit, periodValue };
};

/**
 * The i18n key and params that spell a period as a suffix: `P1M` reads
 * "mo", `P3M` reads "3 mo". A single unit reuses `plans.<unit>`; anything
 * longer goes through `plans.period.multiple.<unit>` with `{{value}}`.
 */
export const getPeriodLabelKey = ({
  periodUnit,
  periodValue,
}: PeriodDetails) =>
  periodValue === 1
    ? ({ key: `plans.${periodUnit}`, params: {} } as const)
    : ({
        key: `plans.period.multiple.${periodUnit}`,
        params: { value: periodValue },
      } as const);
