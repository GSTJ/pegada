type SortablePlanPackage = {
  packageType: string;
  product: { price: number };
};

/**
 * Where each plan sits in the list. Yearly leads because it is the plan we
 * want picked, then monthly, then the weekly impulse plan. Anything the
 * offering adds later lands after the three we render on purpose.
 */
const PACKAGE_TYPE_ORDER: Record<string, number> = {
  ANNUAL: 0,
  MONTHLY: 1,
  WEEKLY: 2,
};

const UNRANKED = Object.keys(PACKAGE_TYPE_ORDER).length;

const rankOf = (packageType: string) =>
  PACKAGE_TYPE_ORDER[packageType] ?? UNRANKED;

/**
 * Orders the plan rows by billing period rather than by absolute price, so a
 * price change cannot silently reshuffle the list. Packages that share a rank,
 * including every unrecognised type, keep the previous rule of highest price
 * first. Returns a new array; the offering's own list is left untouched.
 */
export const sortPlanPackages = <T extends SortablePlanPackage>(
  packages: readonly T[],
): T[] =>
  [...packages].sort((a, b) => {
    const rankDifference = rankOf(a.packageType) - rankOf(b.packageType);

    if (rankDifference !== 0) return rankDifference;

    return b.product.price - a.product.price;
  });

/**
 * Package types kept out of the main list once the offering has a yearly or a
 * monthly plan. The weekly plan is the one people mistake for the price of the
 * subscription, and a lifetime or custom package is not part of the
 * subscription ladder at all.
 */
const COLLAPSIBLE_PACKAGE_TYPES = new Set(["WEEKLY", "LIFETIME", "CUSTOM"]);

const PRIMARY_PACKAGE_TYPES = new Set(["ANNUAL", "MONTHLY"]);

/**
 * Splits a sorted list into the plans shown up front and the ones behind a
 * "More plans" toggle. With no yearly or monthly plan to lead with, everything
 * stays up front: hiding the only plan on offer would leave an empty paywall.
 * Order inside each side is the order of the list handed in.
 */
export const partitionPlanPackages = <T extends { packageType: string }>(
  packages: readonly T[],
): { more: T[]; primary: T[] } => {
  const hasLeadPlan = packages.some((pkg) =>
    PRIMARY_PACKAGE_TYPES.has(pkg.packageType),
  );

  if (!hasLeadPlan) return { more: [], primary: [...packages] };

  return {
    more: packages.filter((pkg) =>
      COLLAPSIBLE_PACKAGE_TYPES.has(pkg.packageType),
    ),
    primary: packages.filter(
      (pkg) => !COLLAPSIBLE_PACKAGE_TYPES.has(pkg.packageType),
    ),
  };
};
