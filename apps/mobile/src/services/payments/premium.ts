import type { CustomerInfo } from "react-native-purchases";

/**
 * The RevenueCat entitlement that unlocks Premium. Kept next to the check
 * instead of imported from `./index`, which pulls in the native module, so the
 * pure helpers built on it stay testable.
 */
export const PREMIUM_ENTITLEMENT_ID = "premium";

/** True only when RevenueCat reports the premium entitlement as active. */
export const hasActivePremium = (
  customerInfo: CustomerInfo | null | undefined,
) => customerInfo?.entitlements.active[PREMIUM_ENTITLEMENT_ID] !== undefined;
