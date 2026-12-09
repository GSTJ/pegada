const MONTHS_IN_A_YEAR = 12;
const WEEKS_IN_A_YEAR = 52;

type YearlySavingPrices = {
  /** What a year of monthly charges would cost against. */
  monthlyPrice: number | undefined;
  /** What a year of weekly charges would cost against. */
  weeklyPrice: number | undefined;
  yearlyPrice: number | undefined;
};

/** Rounded down so the badge never promises more than the plans deliver. */
const percentSaved = (
  payAsYouGoYear: number | undefined,
  yearlyPrice: number,
) => {
  if (payAsYouGoYear === undefined || payAsYouGoYear <= 0) return;

  const percent = Math.floor(
    ((payAsYouGoYear - yearlyPrice) / payAsYouGoYear) * 100,
  );

  return percent > 0 ? percent : undefined;
};

/**
 * Percent saved by paying a year up front instead of paying as you go.
 * Compared against a year of monthly charges (x12) and a year of weekly
 * charges (x52), and the larger saving that holds is the one shown, since both
 * are plans the buyer can really pick. An offering with only one of the two
 * compares against that one.
 * Returns undefined when there is no base price, no yearly price, or the
 * yearly plan is not actually cheaper than any base, in which case no badge
 * should be shown.
 */
export const getYearlySavingPercent = ({
  monthlyPrice,
  weeklyPrice,
  yearlyPrice,
}: YearlySavingPrices) => {
  if (yearlyPrice === undefined) return;

  const savings = [
    percentSaved(
      monthlyPrice === undefined ? undefined : monthlyPrice * MONTHS_IN_A_YEAR,
      yearlyPrice,
    ),
    percentSaved(
      weeklyPrice === undefined ? undefined : weeklyPrice * WEEKS_IN_A_YEAR,
      yearlyPrice,
    ),
  ].filter((percent): percent is number => percent !== undefined);

  return savings.length > 0 ? Math.max(...savings) : undefined;
};
