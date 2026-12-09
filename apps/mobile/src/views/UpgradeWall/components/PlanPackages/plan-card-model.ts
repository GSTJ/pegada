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

/** The keys the card passes to `t`, spelled out so a typo fails to compile. */
type PlanLabelKey =
  | "plans.D"
  | "plans.M"
  | "plans.W"
  | "plans.Y"
  | "plans.period.multiple.D"
  | "plans.period.multiple.M"
  | "plans.period.multiple.W"
  | "plans.period.multiple.Y";

type I18nLabel = {
  key: PlanLabelKey;
  params: { value?: number };
};

/** The slice of a RevenueCat product the card prices itself from. */
export type PlanCardProduct = {
  introPrice?: {
    cycles?: number | null;
    periodNumberOfUnits?: number | null;
    periodUnit?: string | null;
    price: number;
  } | null;
  price: number;
  pricePerMonthString?: string | null;
  pricePerWeekString?: string | null;
  priceString: string;
  subscriptionPeriod?: string | null;
};

export type PlanCardPricing = {
  /** The amount in the headline, exactly as the store formatted it. */
  price: string;
  /** What follows the amount ("/yr"), null when the period is unknown. */
  suffix: I18nLabel | null;
  /**
   * The smaller line under the headline ("$0.77/wk"), for a plan that is
   * billed up front but easier to compare per week. Never the headline.
   */
  breakdown: { price: string; suffix: I18nLabel } | null;
};

/**
 * What the headline of a plan card says, for each kind of plan.
 *
 * - Annual leads with the amount actually billed (`priceString` and "/yr"),
 *   which is what the store charges and what Apple requires to be the most
 *   prominent price. The per-week figure sits under it as a smaller breakdown,
 *   falling back to per-month when the store gave no per-week string.
 * - Monthly reads "/mo" and weekly "/wk", each as the amount actually charged,
 *   with no conversion into another period.
 * - Anything else shows its own price and billing period.
 *
 * Every amount is a string the store formatted, so currency symbol and decimal
 * format always match the storefront. Nothing here does arithmetic on prices.
 */
export const getPlanCardPricing = (
  packageType: string,
  product: PlanCardProduct,
): PlanCardPricing => {
  const period = getPeriodDetails(product.subscriptionPeriod);

  switch (packageType) {
    case "ANNUAL": {
      const headline = {
        price: product.priceString,
        suffix: { key: "plans.Y", params: {} },
      } as const;

      if (product.pricePerWeekString) {
        return {
          ...headline,
          breakdown: {
            price: product.pricePerWeekString,
            suffix: { key: "plans.W", params: {} },
          },
        };
      }

      if (product.pricePerMonthString) {
        return {
          ...headline,
          breakdown: {
            price: product.pricePerMonthString,
            suffix: { key: "plans.M", params: {} },
          },
        };
      }

      return { ...headline, breakdown: null };
    }
    case "MONTHLY":
      return {
        breakdown: null,
        price: product.priceString,
        suffix: { key: "plans.M", params: {} },
      };
    case "WEEKLY":
      return {
        breakdown: null,
        price: product.priceString,
        suffix: { key: "plans.W", params: {} },
      };
    default:
      return {
        breakdown: null,
        price: product.priceString,
        suffix: period ? getPeriodLabelKey(period) : null,
      };
  }
};

export type TrialLength =
  | { count: number; unit: "days" }
  | { count: number; unit: "months" };

/**
 * How long the free trial is, or null when there is none.
 *
 * Only a zero-priced intro offer is a free trial: a discounted intro price is
 * not free and must not be sold as it. Day and week units become days; a month
 * stays a month, since converting it to 30 days would be wrong for most of
 * them. Anything the store did not describe cleanly gives no badge rather than
 * a guess.
 */
export const getTrialLength = (
  introPrice: PlanCardProduct["introPrice"],
): TrialLength | null => {
  if (!introPrice || introPrice.price !== 0) return null;

  const units = Math.trunc(Number(introPrice.periodNumberOfUnits));
  const cycles = Math.trunc(Number(introPrice.cycles ?? 1));

  if (!Number.isFinite(units) || units < 1) return null;
  if (!Number.isFinite(cycles) || cycles < 1) return null;

  const total = units * cycles;

  switch (introPrice.periodUnit) {
    case "DAY":
      return { count: total, unit: "days" };
    case "WEEK":
      return { count: total * 7, unit: "days" };
    case "MONTH":
      return { count: total, unit: "months" };
    default:
      return null;
  }
};

/** The i18n key for a trial badge. Plural forms are `_one` and `_other`. */
export const getTrialLabelKey = ({ unit }: TrialLength) =>
  unit === "days" ? "plans.card.trialDays" : "plans.card.trialMonths";
