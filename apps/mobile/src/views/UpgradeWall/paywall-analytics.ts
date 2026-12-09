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

/**
 * The one canonical list of paywall triggers. The `PaywallTrigger` type in
 * `@pegada/shared/analytics/events` is what keeps it honest: add or rename a
 * trigger there and this list stops compiling until it matches.
 */
export const PAYWALL_TRIGGERS = [
  "like_limit",
  "swipe_back",
  "profile_plan",
  "likes_you",
  "new_match",
  "remove_ads",
  "onboarding",
  "other",
] as const satisfies readonly PaywallTrigger[];

// Fails to compile when a `PaywallTrigger` is missing from the list above.
type MissingTrigger = Exclude<
  PaywallTrigger,
  (typeof PAYWALL_TRIGGERS)[number]
>;
export const assertEveryTriggerListed: [MissingTrigger] extends [never]
  ? true
  : never = true;

export const isPaywallTrigger = (value: unknown): value is PaywallTrigger =>
  (PAYWALL_TRIGGERS as readonly unknown[]).includes(value);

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
