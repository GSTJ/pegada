import type { PaywallTrigger } from "@pegada/shared/analytics/events";

/** The slice of a RevenueCat package the paywall events read. */
type AnalyticsPackage = {
  product: {
    currencyCode: string;
    identifier: string;
    introPrice?: { price: number } | null;
    price: number;
    subscriptionPeriod?: string | null;
  };
};

const PAYWALL_TRIGGERS: readonly PaywallTrigger[] = [
  "ad_close",
  "like_limit",
  "likes_you",
  "new_match",
  "onboarding",
  "other",
  "profile_plan",
  "swipe_back",
];

export const isPaywallTrigger = (value: unknown): value is PaywallTrigger =>
  PAYWALL_TRIGGERS.some((trigger) => trigger === value);

/**
 * The paywall route reads its trigger from a search param, which expo-router
 * types as `string | string[]`. Anything that is not a known trigger, or a
 * caller that forgot to say, reads as "other".
 */
export const resolvePaywallTrigger = (param: unknown): PaywallTrigger =>
  isPaywallTrigger(param) ? param : "other";

/**
 * What a plan is worth, from the store's own numbers. A trial is only a trial
 * when the intro price is exactly zero; a discounted intro price is not free.
 */
export const getPackageProperties = (pkg: AnalyticsPackage) => {
  const { product } = pkg;

  return {
    currency: product.currencyCode,
    package: product.identifier,
    period: product.subscriptionPeriod || null,
    price: product.price,
    trial: product.introPrice?.price === 0,
  };
};

/** Properties shared by every `Upgrade` event, whichever stage it is. */
export const getUpgradeProperties = (
  pkg: AnalyticsPackage | null | undefined,
  trigger: PaywallTrigger,
) => ({
  ...(pkg ? getPackageProperties(pkg) : {}),
  trigger,
});

export const getSecondsOnScreen = (mountedAt: number, now: number) =>
  Math.max(0, Math.round((now - mountedAt) / 1000));
