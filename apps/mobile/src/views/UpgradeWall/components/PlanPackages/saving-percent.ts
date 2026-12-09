const MONTHS_IN_A_YEAR = 12;

type YearlySavingPrices = {
  /** What a year of monthly charges is measured against. */
  monthlyPrice: number | undefined;
  yearlyPrice: number | undefined;
};

/**
 * Percent saved by paying a year up front instead of paying month by month.
 * The anchor is a year of monthly charges (x12) and nothing else: weekly
 * pricing is deliberately kept out, since a x52 anchor inflates the badge
 * with a plan most buyers never compare against.
 * Rounded down so the badge never promises more than the plans deliver.
 * Returns undefined when there is no monthly price, no yearly price, or the
 * yearly plan is not actually cheaper, in which case no badge should show.
 */
export const getYearlySavingPercent = ({
  monthlyPrice,
  yearlyPrice,
}: YearlySavingPrices) => {
  if (yearlyPrice === undefined) return;
  if (monthlyPrice === undefined || monthlyPrice <= 0) return;

  const monthlyYear = monthlyPrice * MONTHS_IN_A_YEAR;
  const percent = Math.floor(((monthlyYear - yearlyPrice) / monthlyYear) * 100);

  return percent > 0 ? percent : undefined;
};
