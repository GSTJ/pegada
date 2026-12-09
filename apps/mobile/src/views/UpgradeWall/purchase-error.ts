import type { PURCHASES_ERROR_CODE } from "react-native-purchases";

/**
 * What a failed purchase means to the person holding the phone, which is
 * fewer things than RevenueCat has error codes for.
 */
export type PurchaseErrorKind =
  | "already_owned"
  | "cancelled"
  | "in_progress"
  | "network"
  | "not_active"
  | "not_allowed"
  | "pending"
  | "store_problem"
  | "unknown";

/**
 * Keyed by the code's value, typed against the enum so a renamed or removed
 * code in a RevenueCat upgrade fails to compile. The enum is a type-only
 * import on purpose: the values are plain strings, and this file stays free of
 * the native module so it can be unit tested.
 */
const KIND_BY_CODE: Partial<
  Record<`${PURCHASES_ERROR_CODE}`, PurchaseErrorKind>
> = {
  // PURCHASE_CANCELLED_ERROR
  "1": "cancelled",
  // STORE_PROBLEM_ERROR
  "2": "store_problem",
  // PURCHASE_NOT_ALLOWED_ERROR
  "3": "not_allowed",
  // PRODUCT_ALREADY_PURCHASED_ERROR
  "6": "already_owned",
  // RECEIPT_ALREADY_IN_USE_ERROR
  "7": "already_owned",
  // NETWORK_ERROR
  "10": "network",
  // OPERATION_ALREADY_IN_PROGRESS_ERROR (a second tap while the first is live)
  "15": "in_progress",
  // PAYMENT_PENDING_ERROR (Ask to Buy, SCA, a slow payment method)
  "20": "pending",
  // OFFLINE_CONNECTION_ERROR
  "35": "network",
};

/**
 * Reads a purchase failure by its RevenueCat error code. Anything that is not
 * a RevenueCat error (a plain Error, a string, null) is "unknown", so the
 * caller always has a branch to take.
 */
export const mapPurchaseError = (error: unknown): PurchaseErrorKind => {
  if (typeof error !== "object" || error === null) return "unknown";

  // The store charged, but RevenueCat did not hand back an active entitlement.
  // Matched by name so this file stays free of the payments service (and with
  // it the native module).
  if ("name" in error && error.name === "PurchaseNotActiveError") {
    return "not_active";
  }

  // Android reports a cancel through this flag as well as the code.
  if ("userCancelled" in error && error.userCancelled === true) {
    return "cancelled";
  }

  if (!("code" in error)) return "unknown";

  const { code } = error;

  if (typeof code !== "string" && typeof code !== "number") return "unknown";

  const key = String(code) as `${PURCHASES_ERROR_CODE}`;

  return KIND_BY_CODE[key] ?? "unknown";
};

/**
 * RevenueCat code 7: the store account's receipt is already attached to a
 * different Pegada account, so a restore cannot move it here. Worth its own
 * message, since "try again" will never fix it.
 */
export const isReceiptInUseError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }

  return String(error.code) === "7";
};
