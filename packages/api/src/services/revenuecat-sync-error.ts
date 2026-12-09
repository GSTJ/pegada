/**
 * RevenueCat could not be asked, or answered with something we cannot read.
 * Typed so the route can turn it into a `TRPCError` without string matching,
 * and so a caller can tell "RevenueCat is down" from "you are not premium".
 */
export class RevenueCatSyncError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "RevenueCatSyncError";
    this.status = status;
  }
}
