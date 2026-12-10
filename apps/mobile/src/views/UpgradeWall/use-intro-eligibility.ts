import type { PurchasesPackage } from "react-native-purchases";

import { useQueries, useQuery } from "@tanstack/react-query";

import { payments } from "@/services/payments";
import { queryClient } from "@/services/query-client";

const ELIGIBILITY_KEY = "PAYMENT_INTRO_ELIGIBILITY";

/**
 * What the store already said about a product, read straight from the cache.
 * False when nothing has resolved, so analytics never claims a trial early.
 */
export const getCachedIntroEligibility = (productIdentifier: string) =>
  queryClient.getQueryData([ELIGIBILITY_KEY, productIdentifier]) === true;

const eligibilityQuery = (pkg: PurchasesPackage) => ({
  // Per product, so the plan cards and the CTA share one store lookup. The
  // answer does not change while the paywall is open.
  queryKey: [ELIGIBILITY_KEY, pkg.product.identifier],
  queryFn: () => payments.getIntroEligibility(pkg),
  retry: false,
  staleTime: Infinity,
});

/**
 * Whether the user can still claim this plan's free trial. False until the
 * store has answered, so the trial UI never flashes in and back out.
 */
export const useIntroEligibility = (
  pkg: PurchasesPackage | null | undefined,
) => {
  const query = useQuery({
    ...(pkg
      ? eligibilityQuery(pkg)
      : { queryFn: () => false, queryKey: [ELIGIBILITY_KEY, null] }),
    enabled: Boolean(pkg),
  });

  return query.data === true;
};

/** The same answer for every plan in the list, keyed by product identifier. */
export const useIntroEligibilityMap = (packages: PurchasesPackage[]) =>
  useQueries({
    queries: packages.map(eligibilityQuery),
    combine: (results) =>
      Object.fromEntries(
        packages.map((pkg, index) => [
          pkg.product.identifier,
          results[index]?.data === true,
        ]),
      ),
  });
