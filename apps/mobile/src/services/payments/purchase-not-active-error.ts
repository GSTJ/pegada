/** The store returned, but RevenueCat has not granted the premium entitlement. */
export class PurchaseNotActiveError extends Error {
  constructor() {
    super("Purchase completed without an active premium entitlement");
    this.name = "PurchaseNotActiveError";
  }
}
