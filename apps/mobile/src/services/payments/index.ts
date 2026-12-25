import type {
  CustomerInfo,
  PurchasesOffering,
  PurchasesPackage,
} from "react-native-purchases";

import { Alert, Platform } from "react-native";

import * as Device from "expo-device";

import i18n from "i18next";
import Purchases, {
  INTRO_ELIGIBILITY_STATUS,
  LOG_LEVEL,
} from "react-native-purchases";

import { getTrcpContext } from "@/contexts/trcp-context";
import { config } from "@/services/config";
import { sendError } from "@/services/error-tracking";
import { getLoggedUserID } from "@/services/get-logged-user-id";
import { hasActivePremium } from "@/services/payments/premium";
import { PurchaseNotActiveError } from "@/services/payments/purchase-not-active-error";
import { queryClient } from "@/services/query-client";

export { PurchaseNotActiveError };

export enum PaymentCacheKey {
  CustomerInfo = "PAYMENT_CUSTOMER_INFO_KEY",
  CustomerLogin = "PAYMENT_CUSTOMER_LOGIN_KEY",
  Offerings = "PAYMENT_OFFERINGS_KEY",
}

const revenueCatApiKey = Platform.select({
  ios: config.REVENUE_CAT_IOS_API_KEY,
  macos: config.REVENUE_CAT_IOS_API_KEY,
  android: config.REVENUE_CAT_ANDROID_API_KEY,
  default: "", // This is not used, but it's needed to make TypeScript happy
});

/**
 * Some build environments (CI, local sims, preview builds) ship with placeholder
 * RevenueCat keys (e.g. "ci-stub", "placeholder_revenuecat", empty). RevenueCat
 * throws on every call when the key is invalid, which would crash the app to
 * the global ErrorBoundary if a useSuspenseQuery hook propagated the error.
 * Detect those keys up-front so the payments service can degrade gracefully
 * without making real network calls. Real RevenueCat iOS keys start with
 * "appl_" and Android keys start with "goog_".
 */
const isStubRevenueCatKey =
  !revenueCatApiKey ||
  revenueCatApiKey === "ci-stub" ||
  revenueCatApiKey.startsWith("ci-stub") ||
  revenueCatApiKey.startsWith("placeholder") ||
  (!revenueCatApiKey.startsWith("appl_") &&
    !revenueCatApiKey.startsWith("goog_"));

const init = () => {
  if (__DEV__) {
    Purchases.setLogLevel(LOG_LEVEL.VERBOSE).catch(sendError);
  }

  if (isStubRevenueCatKey) {
    // Skip configure with a known-bad key. Every subsequent call would otherwise
    // throw "Invalid API Key" and propagate through the suspense boundary.
    return;
  }

  try {
    Purchases.configure({ apiKey: revenueCatApiKey });
  } catch (error) {
    sendError(error);
  }
};

/**
 * How old the cached dog can be for the login to read the email and name off
 * it. The launch fetched it seconds earlier, and an edit writes to the cache.
 */
const LOGIN_DOG_STALE_TIME_MS = 60_000;

const logIn = async () => {
  const userID = await getLoggedUserID();

  if (!userID) {
    throw new Error(
      "Make sure the login is only called when the user is authenticated",
    );
  }

  if (isStubRevenueCatKey) {
    return null;
  }

  try {
    const userData = await Purchases.logIn(userID);

    queryClient.setQueryData(
      [PaymentCacheKey.CustomerInfo],
      () => userData.customerInfo,
    );

    // Asynchronously set the email and display name
    getTrcpContext()
      .myDog.get.fetch(undefined, { staleTime: LOGIN_DOG_STALE_TIME_MS })
      .then(async (response) => {
        await Purchases.setEmail(response?.user.email ?? "");
        await Purchases.setDisplayName(response?.name ?? "");
      })
      .catch(sendError);

    return userData;
  } catch (error) {
    // Rethrown on purpose. Swallowing it cached a null login for the whole
    // session (staleTime Infinity), so the next purchase was attributed to
    // `$RCAnonymousID:` and the webhook ignores those ids. `usePaymentsLogin`
    // retries, and a failed run is not cached as a result.
    sendError(error);
    throw error;
  }
};

/**
 * Synthesizes a `PurchasesOffering` shape sufficient for the upgrade-wall UI
 * (PlanPackages + PlanCard). Only the fields the React
 * tree actually reads are populated — anything else stays undefined and is
 * cast through `unknown` because the full RC type has ~40 fields most of
 * which the mobile never touches.
 *
 * Used in two scenarios:
 *   1. Maestro E2E flow 25-upgrade-journey — the simulator has no StoreKit
 *      account configured, so a real `Purchases.getOfferings()` resolves
 *      with `current: null` and the UI renders empty space + a loading CTA.
 *      The validator caught exactly that ("plan rows show loading dots").
 *   2. Local development on the iOS simulator when no StoreKit configuration
 *      file is wired into the active Xcode scheme. Same failure mode.
 *
 * Production builds (real RC key, MAESTRO_E2E unset) never reach this code
 * path — `isStubRevenueCatKey` is false and `Purchases.getOfferings()`
 * returns real App Store / Play Store pricing.
 */
const buildMaestroSyntheticOfferings = (): PurchasesOffering => {
  const monthlyPrice = 9.99;
  const yearlyPrice = 49.99;
  const weeklyPrice = 4.99;

  const baseProduct = {
    description: "Pegada Premium",
    title: "Pegada Premium",
    currencyCode: "USD",
    introPrice: null,
    discounts: null,
    productCategory: "SUBSCRIPTION",
    productType: "AUTO_RENEWABLE_SUBSCRIPTION",
    subscriptionPeriod: "P1M",
    defaultOption: null,
    subscriptionOptions: null,
    presentedOfferingIdentifier: "default",
  };

  // String literals (not ProductIdentifier.*) because the enum is declared
  // further down in this file, and these are the ids the stores publish.
  const monthlyProduct = {
    ...baseProduct,
    identifier: "premium_monthly",
    price: monthlyPrice,
    priceString: `$${monthlyPrice.toFixed(2)}`,
    pricePerWeek: monthlyPrice / 4,
    pricePerMonth: monthlyPrice,
    pricePerYear: monthlyPrice * 12,
    pricePerWeekString: `$${(monthlyPrice / 4).toFixed(2)}`,
    pricePerMonthString: `$${monthlyPrice.toFixed(2)}`,
    pricePerYearString: `$${(monthlyPrice * 12).toFixed(2)}`,
    subscriptionPeriod: "P1M",
  };

  const yearlyProduct = {
    ...baseProduct,
    identifier: "premium_yearly",
    price: yearlyPrice,
    priceString: `$${yearlyPrice.toFixed(2)}`,
    pricePerWeek: yearlyPrice / 52,
    pricePerMonth: yearlyPrice / 12,
    pricePerYear: yearlyPrice,
    pricePerWeekString: `$${(yearlyPrice / 52).toFixed(2)}`,
    pricePerMonthString: `$${(yearlyPrice / 12).toFixed(2)}`,
    pricePerYearString: `$${yearlyPrice.toFixed(2)}`,
    subscriptionPeriod: "P1Y",
  };

  const weeklyProduct = {
    ...baseProduct,
    identifier: "premium_weekly",
    price: weeklyPrice,
    priceString: `$${weeklyPrice.toFixed(2)}`,
    pricePerWeek: weeklyPrice,
    pricePerMonth: weeklyPrice * 4,
    pricePerYear: weeklyPrice * 52,
    pricePerWeekString: `$${weeklyPrice.toFixed(2)}`,
    pricePerMonthString: `$${(weeklyPrice * 4).toFixed(2)}`,
    pricePerYearString: `$${(weeklyPrice * 52).toFixed(2)}`,
    subscriptionPeriod: "P1W",
  };

  const monthlyPackage = {
    identifier: "$rc_monthly",
    packageType: "MONTHLY",
    product: monthlyProduct,
    offeringIdentifier: "default",
    presentedOfferingContext: { offeringIdentifier: "default" },
  };

  const yearlyPackage = {
    identifier: "$rc_annual",
    packageType: "ANNUAL",
    product: yearlyProduct,
    offeringIdentifier: "default",
    presentedOfferingContext: { offeringIdentifier: "default" },
  };

  const weeklyPackage = {
    identifier: "$rc_weekly",
    packageType: "WEEKLY",
    product: weeklyProduct,
    offeringIdentifier: "default",
    presentedOfferingContext: { offeringIdentifier: "default" },
  };

  return {
    identifier: "default",
    serverDescription: "Pegada Premium (Maestro/Sim fallback)",
    metadata: {},
    availablePackages: [monthlyPackage, yearlyPackage, weeklyPackage],
    lifetime: null,
    annual: yearlyPackage,
    sixMonth: null,
    threeMonth: null,
    twoMonth: null,
    monthly: monthlyPackage,
    weekly: weeklyPackage,
  } as unknown as PurchasesOffering;
};

const isIosSimulator = Platform.OS === "ios" && !Device.isDevice;

/** How long the paywall waits on the store before it gives up and says so. */
export const OFFERINGS_TIMEOUT_MS = 10_000;

export type OfferingsFailureReason = "empty" | "error" | "timeout";

/**
 * Why the plan list could not be built. Thrown instead of returning null so
 * the offerings query errors and the paywall shows a retry state, rather than
 * an empty list above a CTA that spins forever.
 */
export class OfferingsUnavailableError extends Error {
  readonly reason: OfferingsFailureReason;
  readonly cause?: unknown;

  constructor(reason: OfferingsFailureReason, cause?: unknown) {
    super(`Offerings unavailable: ${reason}`);
    this.name = "OfferingsUnavailableError";
    this.reason = reason;
    this.cause = cause;
  }
}

const getOfferingsWithTimeout = async () => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new OfferingsUnavailableError("timeout"));
    }, OFFERINGS_TIMEOUT_MS);
  });

  try {
    return await Promise.race([Purchases.getOfferings(), timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const getOfferings = async () => {
  // Maestro/sim fallback path. See `buildMaestroSyntheticOfferings` for the
  // full rationale — both Maestro CI and local sim development would
  // otherwise render the upgrade wall with empty plan rows + a perpetually
  // loading CTA, because StoreKit cannot resolve real pricing without an
  // attached `.storekit` configuration in the Xcode scheme.
  if (isStubRevenueCatKey) {
    return buildMaestroSyntheticOfferings();
  }

  try {
    const offerings = await getOfferingsWithTimeout();

    if (!offerings.current) {
      // Same fallback for real RC keys when running on an iOS simulator
      // without a StoreKit configuration file attached, so the screen at
      // least renders for a developer to check layout and copy.
      if (isIosSimulator) {
        return buildMaestroSyntheticOfferings();
      }

      // A real device with no current offering has nothing to sell. Say so
      // instead of handing back an empty list.
      throw new OfferingsUnavailableError("empty");
    }

    return offerings.current;
  } catch (error) {
    const failure =
      error instanceof OfferingsUnavailableError
        ? error
        : new OfferingsUnavailableError("error", error);

    sendError(failure);
    throw failure;
  }
};

const getCustomerInfo = async (): Promise<CustomerInfo | null> => {
  if (isStubRevenueCatKey) {
    // Maestro-mock-only: once the test has granted premium, every subsequent
    // getCustomerInfo (e.g. on window-focus refetch) must keep returning the
    // synthetic payload, or React Query will overwrite the premium state
    // with null and the UI will flip back to "Free" while still on screen.
    if (maestroSyntheticCustomerInfo) {
      return maestroSyntheticCustomerInfo;
    }
    return null;
  }

  try {
    return await Purchases.getCustomerInfo();
  } catch (error) {
    sendError(error);

    // A refetch (window focus, say) that fails must not overwrite what we
    // already know with null, or a paying user who opens the app offline reads
    // as free. Null is only the answer when there was nothing to keep.
    return (
      queryClient.getQueryData<CustomerInfo>([PaymentCacheKey.CustomerInfo]) ??
      null
    );
  }
};

export enum ProductIdentifier {
  Monthly = "premium_monthly",
  Yearly = "premium_yearly",
}

export enum Entitlement {
  Premium = "premium",
}

export enum UserPlan {
  Free = "FREE",
  Premium = "PREMIUM",
}

/**
 * Maestro-only path. RevenueCat's native purchase sheet cannot be driven
 * from an iOS simulator in CI, so under BOTH gates
 * (`EXPO_PUBLIC_MAESTRO_E2E === "1"` AND `isStubRevenueCatKey`) we route
 * the purchase tap to a dev-only tRPC mutation that updates the user's
 * plan on the backend, then synthesize a `CustomerInfo`-shaped payload
 * and push it into the queryClient. This triggers the same React state
 * transitions a real RC `addCustomerInfoUpdateListener` callback would,
 * giving Maestro a deterministic way to assert the post-purchase UI.
 *
 * This branch is impossible to hit on a production build:
 *   - The Maestro env var is never set in non-CI builds.
 *   - The stub-key guard already short-circuits when RC has a real key.
 *   - The backend endpoint itself is gated by NODE_ENV !== "production"
 *     AND MAESTRO_E2E=1 (see packages/api/src/routes/payment.ts).
 */
const isMaestroMockMode = config.MAESTRO_E2E === "1" && isStubRevenueCatKey;

// Holds the synthetic CustomerInfo created by a successful mock purchase
// so subsequent refetches (window-focus) keep returning premium instead of
// dropping back to `null`. Module-level — lives for the lifetime of the
// process, which matches a Maestro flow's single-launch lifecycle.
let maestroSyntheticCustomerInfo: CustomerInfo | null = null;

const maestroMockPurchase = async (pkg: PurchasesPackage) => {
  const trpc = getTrcpContext();
  if (!trpc) {
    throw new Error("tRPC context unavailable for Maestro mock purchase");
  }

  await trpc.client.payment.maestroGrantPremium.mutate();

  // Synthesize the minimum shape consumers (useCustomerPlan, getPlan,
  // the upgrade-wall analytics) read from
  // CustomerInfo. The full RC type has ~30 fields; only entitlements is
  // load-bearing for the UI under test.
  const now = new Date();
  const farFuture = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  const premiumEntitlement = {
    identifier: Entitlement.Premium,
    isActive: true,
    willRenew: true,
    periodType: "NORMAL",
    latestPurchaseDate: now.toISOString(),
    latestPurchaseDateMillis: now.getTime(),
    originalPurchaseDate: now.toISOString(),
    originalPurchaseDateMillis: now.getTime(),
    expirationDate: farFuture.toISOString(),
    expirationDateMillis: farFuture.getTime(),
    store: "APP_STORE",
    productIdentifier: pkg.product.identifier,
    productPlanIdentifier: pkg.product.identifier,
    isSandbox: true,
    unsubscribeDetectedAt: null,
    billingIssueDetectedAt: null,
    ownershipType: "PURCHASED",
    verification: "NOT_REQUESTED",
  };

  const synthetic = {
    entitlements: {
      all: { [Entitlement.Premium]: premiumEntitlement },
      active: { [Entitlement.Premium]: premiumEntitlement },
      verification: "NOT_REQUESTED",
    },
    activeSubscriptions: [pkg.product.identifier],
    allPurchasedProductIdentifiers: [pkg.product.identifier],
    nonSubscriptionTransactions: [],
    latestExpirationDate: farFuture.toISOString(),
    firstSeen: now.toISOString(),
    originalAppUserId: (await getLoggedUserID()) ?? "maestro",
    requestDate: now.toISOString(),
    allExpirationDates: { [pkg.product.identifier]: farFuture.toISOString() },
    allPurchaseDates: { [pkg.product.identifier]: now.toISOString() },
    originalApplicationVersion: null,
    originalPurchaseDate: now.toISOString(),
    managementURL: null,
  } as unknown as CustomerInfo;

  maestroSyntheticCustomerInfo = synthetic;
  queryClient.setQueryData([PaymentCacheKey.CustomerInfo], synthetic);

  // Return a shape compatible with Purchases.purchasePackage's resolved
  // value so the UpgradeWall mutation's onSuccess handler is happy.
  return {
    productIdentifier: pkg.product.identifier,
    customerInfo: synthetic,
    transaction: null,
  };
};

const purchasePackage = async (
  ...props: Parameters<typeof Purchases.purchasePackage>
) => {
  if (isMaestroMockMode) {
    const [pkg] = props;
    return maestroMockPurchase(pkg) as unknown as ReturnType<
      typeof Purchases.purchasePackage
    >;
  }

  if (isIosSimulator) {
    Alert.alert(
      i18n.t("plans.simulator.title"),
      i18n.t("plans.simulator.purchaseUnavailable"),
    );
    throw new Error(
      "Purchases are not available in the IOS simulator. Please try on a real device.",
    );
  }

  // Failures keep their RevenueCat error code so the paywall can tell a
  // cancel, a pending payment and an already-owned product apart. The caller
  // owns that decision (see `mapPurchaseError`), so nothing is swallowed here.
  const result = await Purchases.purchasePackage(...props);

  // A purchase only counts once RevenueCat says the entitlement is active. A
  // resolved call without it must not read as success on the paywall.
  if (!hasActivePremium(result.customerInfo)) {
    throw new PurchaseNotActiveError();
  }

  return result;
};

const getPlanByEntitlement = (entitlement: Entitlement) => {
  switch (entitlement) {
    case Entitlement.Premium:
      return UserPlan.Premium;
    default:
      return UserPlan.Free;
  }
};

/**
 * RevenueCat lists an entitlement as active until its next sync, so a cached
 * CustomerInfo can still carry one that lapsed while the app was closed or
 * offline. An expiration date in the past means it is over. No date (lifetime,
 * or a shape without one) or one we cannot read keeps it live: a paying user
 * is never downgraded on a guess.
 */
const isEntitlementLive = (
  entitlement: { expirationDate?: string | null } | undefined,
  now = Date.now(),
) => {
  if (!entitlement) return false;
  if (!entitlement.expirationDate) return true;

  const expiresAt = new Date(entitlement.expirationDate).getTime();

  return Number.isNaN(expiresAt) || expiresAt > now;
};

const getPlan = (customerInfo?: CustomerInfo | null) => {
  if (!customerInfo) {
    return undefined;
  }

  for (const entitlement of Object.values(Entitlement)) {
    const active = customerInfo.entitlements.active[entitlement];

    if (isEntitlementLive(active)) {
      return {
        ...active,
        userPlan: getPlanByEntitlement(entitlement),
      };
    }
  }

  return {
    expirationDate: undefined,
    userPlan: UserPlan.Free,
  };
};

/**
 * Whether we know the user's plan.
 * - `unknown`: nothing has resolved yet (`undefined`, no cache entry). Treated
 *   as neither premium nor free: callers hold back rather than guess.
 * - `free`: CustomerInfo resolved without an active premium entitlement. That
 *   includes a resolved null (RevenueCat failed, or is unconfigured).
 * - `premium`: an active premium entitlement. The Maestro synthetic purchase
 *   carries one, so it reads as premium too.
 */
export type PlanStatus = "premium" | "free" | "unknown";

const getPlanStatusFromCustomerInfo = (
  customerInfo: CustomerInfo | null | undefined,
): PlanStatus => {
  if (customerInfo === undefined) return "unknown";

  return getPlan(customerInfo)?.userPlan === UserPlan.Premium
    ? "premium"
    : "free";
};

/**
 * Restores what the store account owns and hands back RevenueCat's answer, so
 * the caller can tell a real restore from an account with nothing to restore.
 * Null when there is no RevenueCat to ask (a stub key with no mock purchase).
 */
const restorePurchases = async (): Promise<CustomerInfo | null> => {
  if (isIosSimulator) {
    Alert.alert(
      i18n.t("plans.simulator.title"),
      i18n.t("plans.simulator.restoreUnavailable"),
    );
    throw new Error(
      "Restore is not available in the IOS simulator. Please try on a real device.",
    );
  }

  if (isStubRevenueCatKey) {
    return maestroSyntheticCustomerInfo;
  }

  return await Purchases.restorePurchases();
};

/**
 * Whether this user can still claim the product's intro offer (the free trial),
 * as the store says it, not as the product's price list implies. The paywall
 * only sells a trial to someone this answers true for.
 *
 * - iOS: RevenueCat's eligibility check, and only ELIGIBLE counts. UNKNOWN is
 *   treated as not eligible, since a promise we cannot back is worse than a
 *   plain CTA.
 * - Android: Play only attaches a free trial phase to the default option for a
 *   user who qualifies, so the phase being there is the answer.
 * - The simulator and stub keys have no store to ask, so they are not eligible.
 */
const getIntroEligibility = async (pkg: PurchasesPackage): Promise<boolean> => {
  if (isStubRevenueCatKey || isIosSimulator) return false;

  const { product } = pkg;

  if (Platform.OS === "android") {
    return (product.defaultOption?.freePhase ?? null) !== null;
  }

  // No intro offer on the product, nothing to be eligible for.
  if (!product.introPrice) return false;

  try {
    const result = await Purchases.checkTrialOrIntroductoryPriceEligibility([
      product.identifier,
    ]);

    return (
      result[product.identifier]?.status ===
      INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE
    );
  } catch (error) {
    sendError(error);

    return false;
  }
};

/**
 * What a completed purchase actually was, for the analytics call site.
 *
 * `Upgrade` with `type: "success"` is the only client side signal that somebody
 * paid, and on its own it cannot tell an App Store charge from a sandbox one or
 * from the grant the Maestro flows hand themselves. All three read as revenue
 * in the readout and only one of them is, which is how successful upgrades can
 * show up with no matching RevenueCat webhook event behind them.
 *
 * `null` rather than `false` when the entitlement is missing, because "not a
 * sandbox purchase" and "we could not read the receipt" are different answers.
 */
const describePurchase = (customerInfo?: CustomerInfo | null) => {
  const entitlement = customerInfo?.entitlements.active[Entitlement.Premium];

  return {
    is_sandbox: entitlement?.isSandbox ?? null,
    source: isMaestroMockMode ? ("maestro_mock" as const) : ("store" as const),
  };
};

export const payments = {
  init,
  getOfferings,
  getIntroEligibility,
  purchasePackage,
  describePurchase,
  getPlan,
  getPlanStatusFromCustomerInfo,
  logIn,
  restorePurchases,
  logOut: Purchases.logOut,
  getCustomerInfo,
  addCustomerInfoUpdateListener: Purchases.addCustomerInfoUpdateListener,
};
