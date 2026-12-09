import type {
  CancellationExpirationReason,
  Environment,
  Event,
  EventCancellation,
  EventExpiration,
  EventType,
  PeriodType,
  StoreKind,
  SubscriptionLifecycleEvent,
} from "../types/revenuecat";
import type {
  SubscriptionCancelReason,
  SubscriptionEnvironment,
  SubscriptionEventType,
  SubscriptionPeriodType,
  SubscriptionStore,
} from "@pegada/shared/analytics/events";

import prisma from "@pegada/database";
import { ANALYTICS_EVENTS } from "@pegada/shared/analytics/events";
import { PlanType } from "@prisma/client";

import { captureEvent } from "../shared/analytics";
import { config } from "../shared/config";
import { RevenueCatSyncError } from "./revenuecat-sync-error";
import {
  findNonAnonymousUserIds,
  isAnonymous,
  SubscriptionEventService,
} from "./subscription-event-service";
import { UserService } from "./user-service";

enum RevenueCatEntitlement {
  PREMIUM = "premium",
}

type RevenueCatEvent = {
  event: Event;
};

const getPlanByEntitlements = (entitlements: string[] | null) => {
  for (const entitlement of entitlements ?? []) {
    if (entitlement === RevenueCatEntitlement.PREMIUM) {
      return PlanType.PREMIUM;
    }
  }

  return PlanType.FREE;
};
/**
 * Holds the catalogue's copy of the RevenueCat unions to the real ones.
 *
 * `@pegada/shared` cannot import from `@pegada/api` — it is the dependency, not
 * the dependent — so the catalogue restates these types. This is the assertion
 * that makes the copy safe: add a store or a cancellation reason to
 * `types/revenuecat.ts` and this file stops compiling until the catalogue
 * learns about it too. Types only, nothing at runtime.
 */
type AssertSame<A extends B, B> = A;

export type AssertCatalogueMatchesRevenueCat = [
  AssertSame<EventType, SubscriptionEventType>,
  AssertSame<SubscriptionEventType, EventType>,
  AssertSame<PeriodType, SubscriptionPeriodType>,
  AssertSame<SubscriptionPeriodType, PeriodType>,
  AssertSame<StoreKind, SubscriptionStore>,
  AssertSame<SubscriptionStore, StoreKind>,
  AssertSame<Environment, SubscriptionEnvironment>,
  AssertSame<SubscriptionEnvironment, Environment>,
  AssertSame<CancellationExpirationReason, SubscriptionCancelReason>,
  AssertSame<SubscriptionCancelReason, CancellationExpirationReason>,
];

/**
 * Reads the fields a subscription event carries, when it carries them.
 *
 * TEST and TRANSFER have no product, price or period; the rest do. Widening the
 * union once here keeps the capture below a single call instead of a second
 * switch that would have to be kept in step with the first.
 */
type SubscriptionDetails = Partial<
  Omit<SubscriptionLifecycleEvent, "type"> &
    Pick<EventCancellation, "cancel_reason"> &
    Pick<EventExpiration, "expiration_reason">
>;

const readSubscriptionFields = (event: Event) => {
  const details: SubscriptionDetails = event;

  return {
    product_id: details.product_id ?? null,
    period_type: details.period_type ?? null,
    // RevenueCat's `price` is always USD, whatever `currency` says; the amount
    // that actually matches `currency` is `price_in_purchased_currency`. Named
    // apart so nobody sums the two into a revenue number that is neither.
    price_usd: details.price ?? null,
    price_in_purchased_currency: details.price_in_purchased_currency ?? null,
    currency: details.currency ?? null,
    expiration: details.expiration_at_ms
      ? new Date(details.expiration_at_ms).toISOString()
      : null,
    // CANCELLATION calls it `cancel_reason`, EXPIRATION calls it
    // `expiration_reason`. Same question, so they share one column.
    cancel_reason: details.cancel_reason ?? details.expiration_reason ?? null,
  };
};

const REVENUECAT_SUBSCRIBER_URL = "https://api.revenuecat.com/v1/subscribers/";
const REVENUECAT_TIMEOUT_MS = 8_000;
/** One RevenueCat call per user per this long; the rest read the database. */
export const SYNC_THROTTLE_MS = 5_000;

/**
 * Last RevenueCat call per user, in this process only. A serverless fleet has
 * many processes so this is a politeness limit against a hammering client, not
 * a guarantee. The sync is idempotent, so a second call that slips through
 * costs one extra request and nothing else.
 */
const lastSyncAt = new Map<string, number>();

type RevenueCatEntitlementInfo = {
  expires_date?: string | null;
  grace_period_expires_date?: string | null;
};

type RevenueCatSubscriberResponse = {
  request_date_ms?: number;
  subscriber?: {
    entitlements?: Record<string, RevenueCatEntitlementInfo | undefined>;
  };
};

export type PlanSyncResult = {
  plan: PlanType;
  premiumUntil: Date | null;
  /** `revenuecat` when RevenueCat was asked, `db` when we answered from our own row. */
  source: "revenuecat" | "db";
};

const parseDate = (value: string | null | undefined) => {
  if (!value) return null;
  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Is the `premium` entitlement paying out right now?
 *
 * A missing `expires_date` is a non-expiring grant (lifetime or promotional).
 * An unparseable one is treated as inactive: this feeds an upgrade, and an
 * upgrade must be backed by a date we can read. A billing-retry grace period
 * keeps access, so it counts the same way the store does.
 */
export const readActivePremium = (
  entitlement: RevenueCatEntitlementInfo | undefined,
  now: Date,
): { active: false } | { active: true; premiumUntil: Date | null } => {
  if (!entitlement) return { active: false };

  const { expires_date: expires, grace_period_expires_date: grace } =
    entitlement;

  if (expires === null || expires === undefined) {
    return { active: true, premiumUntil: null };
  }

  const expiresAt = parseDate(expires);
  const graceAt = parseDate(grace);
  const candidates = [expiresAt, graceAt].filter(
    (date): date is Date => date !== null && date.getTime() > now.getTime(),
  );

  if (candidates.length === 0) return { active: false };

  return {
    active: true,
    premiumUntil: new Date(Math.max(...candidates.map((d) => d.getTime()))),
  };
};

class PaymentService {
  async handleRevenueCatEvent({ event }: RevenueCatEvent) {
    // Reporting only, and it swallows its own failures, so a broken
    // subscription log can never cost a subscriber their entitlement.
    await SubscriptionEventService.record({ event });

    const { app_user_id: userID, type } = event;

    // Every type, before the switch, including the nine this service ignores.
    // Trial to paid conversion and cancellation rate are both questions about
    // the events no plan mutation reads, so capturing only the handled ones
    // would answer neither. Nothing below this line changes what the switch
    // does with the event.
    captureEvent(userID ?? "", ANALYTICS_EVENTS.SUBSCRIPTION_EVENT, {
      type,
      store: event.store,
      environment: event.environment,
      ...readSubscriptionFields(event),
    });

    switch (type) {
      case "TRANSFER": {
        return this.transferSubscription({
          transferredTo: event.transferred_to,
          transferredFrom: event.transferred_from,
        });
      }
      case "RENEWAL":
      case "INITIAL_PURCHASE": {
        if (isAnonymous(userID)) return;

        const plan = getPlanByEntitlements(event.entitlement_ids);
        return this.createSubscription({ userID, plan });
      }

      case "EXPIRATION":
        if (isAnonymous(userID)) return;

        return this.cancelSubscription({ userID });

      // Ignore all others
      default:
        break;
    }
  }

  async createSubscription({
    userID,
    plan,
  }: {
    userID: string;
    plan: PlanType;
  }) {
    await UserService.updateUserById(userID, { plan });
  }

  async cancelSubscription({ userID }: { userID: string }) {
    await UserService.updateUserById(userID, {
      plan: PlanType.FREE,
    });
  }

  async transferSubscription({
    transferredFrom,
    transferredTo,
  }: {
    transferredFrom: string[];
    transferredTo: string[];
  }) {
    const transferredFromIds = findNonAnonymousUserIds(transferredFrom);
    const transferredToIds = findNonAnonymousUserIds(transferredTo);

    await prisma.$transaction([
      ...transferredFromIds.map((fromUserID) =>
        UserService.updateUserById(fromUserID, { plan: PlanType.FREE }),
      ),
      ...transferredToIds.map((toUserID) =>
        UserService.updateUserById(toUserID, { plan: PlanType.PREMIUM }),
      ),
    ]);
  }

  /**
   * Asks RevenueCat directly whether this user is subscribed and, if so,
   * makes the database agree. The webhook still owns the lifecycle; this only
   * closes the gap between the purchase sheet closing and the webhook
   * landing, during which the app believes it is premium and the swipe quota
   * does not.
   *
   * Upgrade only. An inactive answer changes nothing: demotion belongs to the
   * EXPIRATION webhook, so a slow or partial REST answer can never cost a
   * subscriber their plan.
   *
   * `userID` must come from the session. It is the RevenueCat app user id, and
   * letting a client choose it would let one account read another's billing.
   * That also means an anonymous `$RCAnonymousID:` is never queried.
   */
  async syncFromRevenueCat(userID: string): Promise<PlanSyncResult> {
    const secret = config.REVENUECAT_SECRET_API_KEY;

    if (!secret || isAnonymous(userID)) return this.readStoredPlan(userID);

    const now = Date.now();
    const previous = lastSyncAt.get(userID);

    if (previous !== undefined && now - previous < SYNC_THROTTLE_MS) {
      return this.readStoredPlan(userID);
    }

    for (const [id, at] of lastSyncAt) {
      if (now - at >= SYNC_THROTTLE_MS) lastSyncAt.delete(id);
    }
    lastSyncAt.set(userID, now);

    let response: Response;
    try {
      response = await fetch(
        `${REVENUECAT_SUBSCRIBER_URL}${encodeURIComponent(userID)}`,
        {
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(REVENUECAT_TIMEOUT_MS),
        },
      );
    } catch (error) {
      throw new RevenueCatSyncError(
        `RevenueCat request failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
    }

    if (!response.ok) {
      throw new RevenueCatSyncError(
        `RevenueCat answered ${response.status}`,
        response.status,
      );
    }

    let body: RevenueCatSubscriberResponse;
    try {
      body = (await response.json()) as RevenueCatSubscriberResponse;
    } catch {
      throw new RevenueCatSyncError("RevenueCat answered with invalid JSON");
    }

    const premium = readActivePremium(
      body.subscriber?.entitlements?.[RevenueCatEntitlement.PREMIUM],
      new Date(now),
    );

    if (!premium.active) {
      return { ...(await this.readStoredPlan(userID)), source: "revenuecat" };
    }

    const user = await UserService.updateUserById(userID, {
      plan: PlanType.PREMIUM,
      premiumUntil: premium.premiumUntil,
    });

    return {
      plan: user.plan,
      premiumUntil: user.premiumUntil,
      source: "revenuecat",
    };
  }

  private async readStoredPlan(userID: string): Promise<PlanSyncResult> {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userID },
      select: { plan: true, premiumUntil: true },
    });

    return { plan: user.plan, premiumUntil: user.premiumUntil, source: "db" };
  }
}

export default PaymentService;
