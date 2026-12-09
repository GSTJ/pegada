import { PaymentCacheKey, payments } from "@/services/payments";
import { queryClient } from "@/services/query-client";

/**
 * Long enough that asking on every swipe near the limit costs nothing, short
 * enough that a price change in RevenueCat still reaches a session that has
 * been open for a while.
 */
const OFFERINGS_STALE_MS = 5 * 60 * 1000;

/**
 * Warms the paywall's plans into the same query the paywall reads, so the
 * screen has them when someone gets there. `prefetchQuery` never throws and
 * skips the fetch while the cached answer is fresh.
 */
export const prefetchOfferings = () =>
  queryClient.prefetchQuery({
    queryKey: [PaymentCacheKey.Offerings],
    queryFn: payments.getOfferings,
    staleTime: OFFERINGS_STALE_MS,
  });
