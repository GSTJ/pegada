import type { CustomerInfo } from "react-native-purchases";

import { hasActivePremium } from "@/services/payments/premium";

export type RestoreResult = "empty" | "restored";

/**
 * What a restore actually did. Only an active premium entitlement counts as
 * restored; a lapsed subscription, an account with no purchases and a
 * RevenueCat that had nothing to answer with (null) all read as empty.
 */
export const describeRestoreResult = (
  customerInfo: CustomerInfo | null | undefined,
): RestoreResult => (hasActivePremium(customerInfo) ? "restored" : "empty");
