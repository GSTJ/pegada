import type { PlanStatus } from "@/services/payments";
import type { CustomerInfo } from "react-native-purchases";

import { useEffect } from "react";

import { useQuery, useSuspenseQuery } from "@tanstack/react-query";

import { identifyUser } from "@/services/get-initial-route-name";
import { PaymentCacheKey, payments } from "@/services/payments";
import { queryClient } from "@/services/query-client";

// This is only called once
const paymentsLoginOptions = {
  queryFn: payments.logIn,
  queryKey: [PaymentCacheKey.CustomerLogin],
  // `logIn` rethrows, so a failed attempt is retried with backoff and is never
  // cached as a result. Left alone, one blip at launch meant no login for the
  // whole session and purchases landing on an anonymous RevenueCat id.
  retry: 3,
  retryOnMount: true,
  refetchOnMount: false,
  refetchOnReconnect: false,
  refetchOnWindowFocus: false,
  staleTime: Infinity,
} as const;

const customerInfoOptions = {
  queryFn: payments.getCustomerInfo,
  queryKey: [PaymentCacheKey.CustomerInfo],
  retryOnMount: false,
  refetchOnMount: false,
  refetchOnReconnect: false,
  refetchOnWindowFocus: true,
} as const;

const usePaymentsLogin = () => useSuspenseQuery(paymentsLoginOptions);

export const useCustomerInfo = () => {
  const loginProps = usePaymentsLogin();

  const customerInfoProps = useSuspenseQuery(customerInfoOptions);

  return {
    ...customerInfoProps,
    isLoading: loginProps.isLoading || customerInfoProps.isLoading,
    error: loginProps.error || customerInfoProps.error,
  };
};

export const useCustomerPlan = () => {
  const { data, ...props } = useCustomerInfo();

  const customerPlan = data ? payments.getPlan(data) : undefined;

  useEffect(() => {
    // Both keys on purpose. `extra.user_plan` is what every existing insight
    // and cohort filters on; `plan` is the name the catalogue uses from here
    // on. Dropping the old one the day the new one starts writing would leave
    // a gap in the middle of anything built on it.
    void identifyUser({
      plan: customerPlan?.userPlan,
      extra: { user_plan: customerPlan?.userPlan },
    });
  }, [customerPlan?.userPlan]);

  return {
    ...props,
    data: customerPlan,
  };
};

/**
 * Where the user's plan stands, without suspending: `unknown` until
 * CustomerInfo has resolved, then `free` or `premium`. Premium-only actions
 * and ad suppression must check for `premium` and hold back on `unknown`, so
 * loading, offline and a RevenueCat failure never read as premium.
 *
 * CustomerInfo is only fetched once the login has settled (succeeded, or
 * failed all its retries). Asking earlier returns the anonymous user's info,
 * which would flash a paying user as free.
 */
export const usePlanStatus = (): PlanStatus => {
  const login = useQuery(paymentsLoginOptions);
  const customerInfo = useQuery({
    ...customerInfoOptions,
    enabled: login.isSuccess || login.isError,
  });

  return payments.getPlanStatusFromCustomerInfo(customerInfo.data);
};

/** Same answer as `usePlanStatus`, read straight from the cache (sagas). */
export const getPlanStatus = (): PlanStatus =>
  payments.getPlanStatusFromCustomerInfo(
    queryClient.getQueryData<CustomerInfo | null>([
      PaymentCacheKey.CustomerInfo,
    ]),
  );

/** True only for a confirmed premium plan. Unknown and free are both false. */
export const useIsPremium = () => usePlanStatus() === "premium";

/** True only for a confirmed premium plan. Unknown and free are both false. */
export const getIsPremium = () => getPlanStatus() === "premium";

export const useOfferings = () => {
  return useSuspenseQuery({
    queryFn: payments.getOfferings,
    queryKey: [PaymentCacheKey.Offerings],
    // One retry so a failure reaches the paywall's retry state in a few
    // seconds, rather than after the default three backoff attempts.
    retry: 1,
    retryOnMount: true,
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
};

// Automatically initialize the payments service
payments.init();

// Automatically update the query data when the customer info changes.
// Guarded so that a misbehaving / unconfigured RevenueCat (e.g. stub API key)
// can't take down the rest of the app at module-import time.
try {
  payments.addCustomerInfoUpdateListener((customerInfo: CustomerInfo) => {
    queryClient.setQueryData([PaymentCacheKey.CustomerInfo], customerInfo);
  });
} catch {
  // Listener attach failed (e.g. RC not configured because of stub API key). Safe to ignore.
}
