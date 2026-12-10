import type { PlanStatus } from "@/services/payments";
import type { CustomerInfo } from "react-native-purchases";

import { useEffect } from "react";

import { useQuery, useSuspenseQuery } from "@tanstack/react-query";

import { identifyUser } from "@/services/get-initial-route-name";
import {
  OfferingsUnavailableError,
  PaymentCacheKey,
  payments,
  UserPlan,
} from "@/services/payments";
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

/**
 * Login and CustomerInfo, both without suspending. `payments.logIn` rethrows,
 * so reading it through `useSuspenseQuery` made a failed RevenueCat login throw
 * during render and send Profile to the root error screen. A failure here is a
 * state to render around, not an exception.
 *
 * CustomerInfo is only fetched once the login has settled (succeeded, or
 * failed all its retries). Asking earlier returns the anonymous user's info,
 * which would flash a paying user as free.
 */
const useCustomerInfoQuery = () => {
  const login = useQuery(paymentsLoginOptions);
  const loginSettled = login.isSuccess || login.isError;

  const customerInfo = useQuery({
    ...customerInfoOptions,
    enabled: loginSettled,
  });

  return { customerInfo, loginSettled };
};

export const useCustomerInfo = () => {
  const { customerInfo, loginSettled } = useCustomerInfoQuery();

  return {
    data: customerInfo.data,
    error: customerInfo.error,
    isError: customerInfo.isError,
    // Pending covers the stretch where the query is held back for the login.
    isLoading: !loginSettled || customerInfo.isPending,
    refetch: customerInfo.refetch,
  };
};

const FREE_PLAN = { expirationDate: undefined, userPlan: UserPlan.Free };

/**
 * `undefined` while loading. A resolved null (RevenueCat failed, or login
 * failed and there is nothing to read) is free, never a throw and never
 * premium.
 */
export const useCustomerPlan = () => {
  const { data, ...props } = useCustomerInfo();

  const customerPlan =
    data === undefined ? undefined : (payments.getPlan(data) ?? FREE_PLAN);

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
 */
export const usePlanStatus = (): PlanStatus => {
  const { customerInfo } = useCustomerInfoQuery();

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

/**
 * One retry for a store error, so a failure reaches the paywall's retry state
 * in a few seconds. A timeout is not retried at all: it has already waited the
 * full 10s, and a second attempt would double the wait before the error state
 * shows.
 */
export const shouldRetryOfferings = (failureCount: number, error: unknown) => {
  if (
    error instanceof OfferingsUnavailableError &&
    error.reason === "timeout"
  ) {
    return false;
  }

  return failureCount < 1;
};

export const useOfferings = () => {
  return useSuspenseQuery({
    queryFn: payments.getOfferings,
    queryKey: [PaymentCacheKey.Offerings],
    retry: shouldRetryOfferings,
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
