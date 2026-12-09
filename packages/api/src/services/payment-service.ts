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
import { PlanType, Prisma } from "@prisma/client";

import { captureEvent } from "../shared/analytics";
import { config } from "../shared/config";
import { getEffectivePlan } from "./effective-plan";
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

type EntitlementCarrier = {
  entitlement_ids?: string[] | null;
  entitlement_id?: string | null;
};

/**
 * The entitlements an event names, or `null` when it names none.
 *
 * RevenueCat deprecated the singular `entitlement_id` for the `entitlement_ids`
 * list, and a payload can still carry only the old field. Reading both means a
 * renewal is not mistaken for "no entitlements" just because of which field
 * RevenueCat filled in.
 */
const readEntitlements = (event: EntitlementCarrier): string[] | null => {
  if (event.entitlement_ids?.length) return event.entitlement_ids;
  if (event.entitlement_id) return [event.entitlement_id];

  return null;
};

/** Events that can put a subscriber on premium, by entitlement. */
const GRANTING_EVENT_TYPES = new Set<EventType>([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "UNCANCELLATION",
  "PRODUCT_CHANGE",
  // Not sold today. Future-proofing for a lifetime product: a non-renewing
  // purchase carries no expiry, so it grants premium with no paid-through date.
  "NON_RENEWING_PURCHASE",
]);

/**
 * Events that are recorded and change nothing. A cancellation or a billing
 * issue is a subscriber who still has access: it lasts until EXPIRATION, which
 * RevenueCat only sends once any grace period has ended. A pause is the same.
 * Acting on them here would demote people the store still considers paid.
 */
const RECORD_ONLY_EVENT_TYPES = new Set<EventType>([
  "CANCELLATION",
  "BILLING_ISSUE",
  "SUBSCRIPTION_PAUSED",
]);

/**
 * An EXPIRATION whose date sits more than this far behind the paid-through date
 * on file is for an older subscription than the one the user holds now (a
 * product change, or a second store), so it must not demote them.
 */
const EXPIRATION_TOLERANCE_MS = 60_000;

type OrderedUpdate = {
  userID: string;
  eventAtMs: number;
  plan: PlanType;
  /** `undefined` leaves the date alone, `null` clears it. */
  premiumUntil?: Date | null;
  /** Skip the write when the user is paid through a later date than this. */
  unlessPaidThroughAfter?: Date;
};

type RejectionReason =
  "missing_entitlements" | "no_premium_entitlement" | "invalid_timestamp";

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
  /**
   * Applies one RevenueCat webhook delivery.
   *
   * This is real money state, so the rule everywhere below is the same: only
   * ever change a plan on data that clearly says to. A delivery that is
   * missing, late, repeated or out of order leaves the user exactly as they
   * were. Three guards carry that:
   *
   * - an event with no entitlements, or no premium among them, never demotes;
   * - every plan change is ordered by `event_timestamp_ms` against the
   *   `planEventAt` already on the user, so an older event cannot undo a newer;
   * - only EXPIRATION demotes, and only when it is not for a subscription the
   *   user has since replaced.
   *
   * Sandbox events are applied on purpose. QA buys with sandbox accounts and
   * needs the plan to flip; the environment is recorded on every event for
   * reporting but is never a reason to ignore one here.
   */
  async handleRevenueCatEvent({ event }: RevenueCatEvent) {
    // Reporting only, and it swallows its own failures, so a broken
    // subscription log can never cost a subscriber their entitlement.
    const outcome = await SubscriptionEventService.record({ event });

    const { app_user_id: userID, type } = event;

    // Every type, before the switch, including the ones this service ignores.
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

    if (RECORD_ONLY_EVENT_TYPES.has(type)) return;

    const eventAtMs = event.event_timestamp_ms;
    const hasTimestamp = Number.isFinite(eventAtMs);

    if (type === "TRANSFER") {
      if (!hasTimestamp) return this.reject(userID, "invalid_timestamp");

      return this.transferSubscription({
        transferredTo: event.transferred_to,
        transferredFrom: event.transferred_from,
        eventAtMs,
      });
    }

    const isGrant = GRANTING_EVENT_TYPES.has(type);
    if (!isGrant && type !== "EXPIRATION") return;
    if (!userID || isAnonymous(userID)) return;

    if (!hasTimestamp) return this.reject(userID, "invalid_timestamp");

    // RevenueCat retries a delivery it thinks failed, and we answer 500 on
    // errors precisely so that it does. A retry whose plan change already
    // landed has nothing left to do. One whose plan change did not (the log
    // write worked, the plan write threw) must still go through, so a repeat
    // is skipped only when the user's own ordering mark proves it was applied.
    if (
      outcome === "duplicate" &&
      (await this.alreadyApplied(userID, eventAtMs))
    ) {
      return;
    }

    // TEST and TRANSFER are the only types without the subscription fields,
    // and both returned above.
    const subscription = event as SubscriptionLifecycleEvent;
    const expirationAtMs = subscription.expiration_at_ms ?? null;

    if (type === "EXPIRATION") {
      return this.expireSubscription({ userID, eventAtMs, expirationAtMs });
    }

    const entitlements = readEntitlements(subscription);

    if (!entitlements) return this.reject(userID, "missing_entitlements");
    if (!entitlements.includes(RevenueCatEntitlement.PREMIUM)) {
      // An entitlement list without premium on a purchase or a renewal is
      // still not a reason to demote. Pegada sells one entitlement, so this
      // is either a payload we misread or a product we have not set up, and
      // either way the plan stays put until EXPIRATION says otherwise.
      return this.reject(userID, "no_premium_entitlement");
    }

    // `expiration_at_ms` is null for a non-renewing purchase, which is a
    // non-expiring grant, and a null `premiumUntil` is trusted by
    // `getEffectivePlan`. A store that omits it on a renewal is read the same
    // way, which errs towards access rather than away from it.
    await this.applyOrdered({
      userID,
      eventAtMs,
      plan: PlanType.PREMIUM,
      premiumUntil: expirationAtMs ? new Date(expirationAtMs) : null,
    });
  }

  /**
   * The plan to enforce for a user row. See `getEffectivePlan`.
   */
  static getEffectivePlan = getEffectivePlan;

  async createSubscription({
    userID,
    plan,
  }: {
    userID: string;
    plan: PlanType;
  }) {
    await UserService.updateUserById(userID, { plan });
  }

  /**
   * Changes the user's plan only if this event is newer than the one that last
   * changed it, and returns whether it did.
   *
   * Raw SQL on purpose. The comparison has to live inside the one `UPDATE`
   * statement, so that two deliveries racing each other cannot both read the
   * old mark and both win. Prisma's `updateMany` does not give that here: under
   * `relationMode = "prisma"` it first selects the matching ids and then
   * updates by id, and a late EXPIRATION slipped between the two and
   * overwrote a RENEWAL that had landed in the gap.
   */
  private async applyOrdered(update: OrderedUpdate) {
    const affected = await prisma.$executeRaw(this.orderedUpdate(update));

    return affected > 0;
  }

  private orderedUpdate({
    userID,
    eventAtMs,
    plan,
    premiumUntil,
    unlessPaidThroughAfter,
  }: OrderedUpdate) {
    const eventAt = new Date(eventAtMs);
    // `undefined` leaves the column alone; `null` clears it.
    const setPremiumUntil =
      premiumUntil === undefined
        ? Prisma.empty
        : Prisma.sql`, "premiumUntil" = ${premiumUntil}`;
    const paidThroughGuard = unlessPaidThroughAfter
      ? Prisma.sql`AND ("premiumUntil" IS NULL OR "premiumUntil" <= ${unlessPaidThroughAfter})`
      : Prisma.empty;

    return Prisma.sql`
      UPDATE "User"
      SET "plan" = ${plan}::"PlanType", "planEventAt" = ${eventAt}${setPremiumUntil}
      WHERE "id" = ${userID}
        AND ("planEventAt" IS NULL OR "planEventAt" < ${eventAt})
        ${paidThroughGuard}
    `;
  }

  private async alreadyApplied(userID: string, eventAtMs: number) {
    const user = await prisma.user.findUnique({
      where: { id: userID },
      select: { planEventAt: true },
    });

    const appliedAt = user?.planEventAt;

    return appliedAt ? appliedAt.getTime() >= eventAtMs : false;
  }

  private reject(userID: string | undefined, reason: RejectionReason) {
    captureEvent(
      userID ?? "revenuecat-webhook",
      ANALYTICS_EVENTS.SUBSCRIPTION_WEBHOOK_REJECTED,
      { reason },
    );
  }

  /**
   * The one place a webhook takes premium away. EXPIRATION is the store saying
   * access has ended, grace period included, so it is the only event allowed
   * to do it.
   *
   * It is still checked against `premiumUntil`: an EXPIRATION for a date well
   * behind the paid-through date on file belongs to a subscription the user no
   * longer relies on (a product change, or a second store), and acting on it
   * would demote someone who is paying right now. Left alone, a user who
   * really did lapse is still caught by `getEffectivePlan` three days after
   * `premiumUntil`.
   */
  private async expireSubscription({
    userID,
    eventAtMs,
    expirationAtMs,
  }: {
    userID: string;
    eventAtMs: number;
    expirationAtMs: number | null;
  }) {
    await this.applyOrdered({
      userID,
      eventAtMs,
      plan: PlanType.FREE,
      unlessPaidThroughAfter: expirationAtMs
        ? new Date(expirationAtMs + EXPIRATION_TOLERANCE_MS)
        : undefined,
    });
  }

  async transferSubscription({
    transferredFrom,
    transferredTo,
    eventAtMs,
  }: {
    transferredFrom: string[];
    transferredTo: string[];
    eventAtMs: number;
  }) {
    const transferredToIds = findNonAnonymousUserIds(transferredTo);
    // An account named on both sides keeps what it is being given. Applying
    // the demotion first would also advance its ordering mark and make the
    // grant that follows look stale.
    const transferredFromIds = findNonAnonymousUserIds(transferredFrom).filter(
      (id) => !transferredToIds.includes(id),
    );

    await prisma.$transaction([
      ...transferredFromIds.map((userID) =>
        prisma.$executeRaw(
          this.orderedUpdate({ userID, eventAtMs, plan: PlanType.FREE }),
        ),
      ),
      // A transfer carries no expiry, so the new holder's paid-through date is
      // unknown. Clearing it is the safe reading: a stale date from an old
      // subscription would otherwise make `getEffectivePlan` lock them out.
      ...transferredToIds.map((userID) =>
        prisma.$executeRaw(
          this.orderedUpdate({
            userID,
            eventAtMs,
            plan: PlanType.PREMIUM,
            premiumUntil: null,
          }),
        ),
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

    // Ordered by RevenueCat's own clock like any webhook, so a webhook that
    // already applied something newer than this snapshot is not overwritten.
    const snapshotAtMs = Number.isFinite(body.request_date_ms)
      ? (body.request_date_ms as number)
      : now;

    await this.applyOrdered({
      userID,
      eventAtMs: snapshotAtMs,
      plan: PlanType.PREMIUM,
      premiumUntil: premium.premiumUntil,
    });

    return { ...(await this.readStoredPlan(userID)), source: "revenuecat" };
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
