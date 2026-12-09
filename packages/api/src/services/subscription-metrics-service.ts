import prisma from "@pegada/database";

/**
 * The only `cancel_reason` RevenueCat documents as money going back: "Customer
 * received a refund from Apple support, a Google Play subscription was
 * refunded through RevenueCat, an Amazon subscription was refunded through
 * Amazon support, or a web subscription was refunded." Every other reason,
 * `UNSUBSCRIBE` above all, is a subscriber turning auto renew off and keeping
 * access until the period ends, which is a cancellation and not a refund.
 * https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields
 */
const REFUND_CANCEL_REASONS = ["CUSTOMER_SUPPORT"];

export type RevenueBreakdown = {
  /** Summed `priceUsd`, the one number that can be added across currencies. */
  totalUsd: number;
  byProduct: Record<string, number>;
  byCurrency: Record<string, { amount: number; usd: number }>;
};

/**
 * Fields are only ever added here: the monthly readout and anything reading
 * its JSON keep working when a new one appears.
 */
export type SubscriptionMetrics = {
  trialStarts: number;
  trialConversions: number;
  renewals: number;
  /** Same number as `autoRenewOff`; kept so existing readers do not break. */
  cancellations: number;
  expirations: number;
  refunds: number;
  /**
   * Subscribers who turned auto renew off and still have access. This is what
   * `cancellations` has always counted. It is not churn: nobody has left until
   * their EXPIRATION arrives, and some of them turn it back on.
   */
  autoRenewOff: number;
  /**
   * Subscribers with access at the end of the window, read from each user's
   * latest event. See `getSubscriptionMetrics` for how "latest" is decided.
   */
  activeSubscribers: number;
  /** Monthly recurring revenue in USD, summed over `activeSubscribers`. */
  mrrUsd: number;
  /** Money in during the window: purchases and paid renewals, gross of refunds. */
  revenueUsdInWindow: RevenueBreakdown;
  /** Users whose first ever INITIAL_PURCHASE (trial starts included) is in the window. */
  netNew: number;
  /**
   * Users whose paid subscription expired in the window and has not come back.
   * A free trial that ran out without converting is not churn, it is
   * `trialsExpired`, so a cohort of lapsed trials cannot pose as lost payers.
   */
  churned: number;
  /** Users whose free trial expired in the window without converting. */
  trialsExpired: number;
  /** `trialConversions / trialStarts`, or `null` when no trial started. */
  trialToPaidRate: number | null;
};

export type SubscriptionMetricsOptions = {
  from: Date;
  to: Date;
  /**
   * Sandbox events come from our own devices and from store review, so they
   * are out of the numbers unless someone is deliberately checking the
   * pipeline works end to end.
   */
  includeSandbox?: boolean;
};

/**
 * Events that say whether a subscriber has access. TEST, TRANSFER, BILLING_ISSUE
 * and SUBSCRIPTION_PAUSED are left out on purpose: as a user's latest event
 * they would hide the purchase or expiration that actually decides it.
 */
const ACTIVE_EVENT_TYPES = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "UNCANCELLATION",
  "PRODUCT_CHANGE",
]);
const STATE_EVENT_TYPES = [...ACTIVE_EVENT_TYPES, "CANCELLATION", "EXPIRATION"];
/** The events that bring money in. A PRODUCT_CHANGE is a proration, not a sale. */
const REVENUE_EVENT_TYPES = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "NON_RENEWING_PURCHASE",
]);
const MILLISECONDS_IN_A_DAY = 24 * 60 * 60 * 1000;
const DAYS_IN_A_MONTH = 30.4375;
const WEEKLY_PERIOD_MONTHS = 12 / 52;

type MetricEvent = {
  eventId: string;
  type: string;
  userId: string | null;
  productId: string | null;
  periodType: string | null;
  price: number | null;
  currency: string | null;
  priceUsd: number | null;
  purchasedAt: Date | null;
  expirationAt: Date | null;
  cancelReason: string | null;
  createdAt: Date;
  raw: unknown;
};

/**
 * When the event happened, by RevenueCat's clock. Webhooks arrive late and out
 * of order, so `createdAt` can put a stale EXPIRATION after the RENEWAL that
 * superseded it; `event_timestamp_ms` cannot. Rows written before the payload
 * was kept fall back to arrival time.
 */
const eventTime = (event: MetricEvent) => {
  const stamped =
    typeof event.raw === "object" && event.raw !== null
      ? (event.raw as { event_timestamp_ms?: unknown }).event_timestamp_ms
      : undefined;

  return typeof stamped === "number" && Number.isFinite(stamped)
    ? stamped
    : event.createdAt.getTime();
};

const byEventTime = (a: MetricEvent, b: MetricEvent) =>
  eventTime(a) - eventTime(b) || a.createdAt.getTime() - b.createdAt.getTime();

/**
 * How many months one billing period covers, to turn a charge into a monthly
 * figure. The product id is the clearest signal; the purchase-to-expiry span is
 * the fallback. `null` when neither says, and that subscriber is then left out
 * of MRR rather than guessed at.
 */
const monthsPerPeriod = (event: MetricEvent): number | null => {
  const productId = event.productId?.toLowerCase() ?? "";

  if (productId.includes("week")) return WEEKLY_PERIOD_MONTHS;
  if (productId.includes("year") || productId.includes("annual")) return 12;
  if (productId.includes("month")) return 1;

  if (event.purchasedAt && event.expirationAt) {
    const spanDays =
      (event.expirationAt.getTime() - event.purchasedAt.getTime()) /
      MILLISECONDS_IN_A_DAY;

    if (spanDays <= 0) return null;
    if (spanDays <= 10) return WEEKLY_PERIOD_MONTHS;

    return Math.max(1, Math.round(spanDays / DAYS_IN_A_MONTH));
  }

  return null;
};

const round = (value: number, places = 2) => {
  const factor = 10 ** places;

  return Math.round(value * factor) / factor;
};

type HistoryIndex = {
  latestByUser: Map<string, MetricEvent>;
  firstPurchaseByUser: Map<string, MetricEvent>;
  lastRenewalTimeByUser: Map<string, number>;
  latestBillingByUser: Map<string, MetricEvent>;
};

/** One pass over the events, oldest first, keeping what each user did last. */
const indexUserHistory = (sorted: MetricEvent[]): HistoryIndex => {
  // Latest state-bearing event per user.
  const latestByUser = new Map<string, MetricEvent>();
  const firstPurchaseByUser = new Map<string, MetricEvent>();
  const lastRenewalTimeByUser = new Map<string, number>();
  // Latest charge that bills the subscriber: where price, product and period
  // come from. The latest state event can be a CANCELLATION or a
  // PRODUCT_CHANGE, which carry no charge of their own, or a trial.
  const latestBillingByUser = new Map<string, MetricEvent>();

  for (const event of sorted) {
    const { userId } = event;

    if (userId) {
      if (
        (event.type === "INITIAL_PURCHASE" || event.type === "RENEWAL") &&
        event.periodType !== "TRIAL"
      ) {
        latestBillingByUser.set(userId, event);
      }

      if (STATE_EVENT_TYPES.includes(event.type)) {
        latestByUser.set(userId, event);
      }
      if (
        event.type === "INITIAL_PURCHASE" &&
        !firstPurchaseByUser.has(userId)
      ) {
        firstPurchaseByUser.set(userId, event);
      }
      if (ACTIVE_EVENT_TYPES.has(event.type)) {
        lastRenewalTimeByUser.set(userId, eventTime(event));
      }
    }
  }

  return {
    latestByUser,
    firstPurchaseByUser,
    lastRenewalTimeByUser,
    latestBillingByUser,
  };
};

/** Whether a user's latest state event still leaves them with access at `to`. */
const hasAccessAt = (latest: MetricEvent, to: Date) => {
  // A CANCELLATION is auto renew turned off, so access runs to its expiry,
  // unless the reason is a refund, which ends it now.
  const keepsAccess =
    ACTIVE_EVENT_TYPES.has(latest.type) ||
    (latest.type === "CANCELLATION" &&
      !REFUND_CANCEL_REASONS.includes(latest.cancelReason ?? ""));

  const { expirationAt } = latest;

  return keepsAccess && expirationAt instanceof Date && expirationAt > to;
};

const monthlyRevenue = (billing: MetricEvent | undefined) => {
  if (!billing?.priceUsd) return 0;

  const months = monthsPerPeriod(billing);

  return months ? billing.priceUsd / months : 0;
};

const countActiveAndMrr = (
  { latestByUser, latestBillingByUser }: HistoryIndex,
  to: Date,
) => {
  let activeSubscribers = 0;
  let mrrUsd = 0;

  for (const [userId, latest] of latestByUser) {
    if (hasAccessAt(latest, to)) {
      activeSubscribers += 1;

      // The latest state event only decides "active". What they pay comes from
      // their latest non-trial purchase or renewal. A subscriber still in a
      // free trial has none yet, so they add a subscriber and no MRR.
      mrrUsd += monthlyRevenue(latestBillingByUser.get(userId));
    }
  }

  return { activeSubscribers, mrrUsd };
};

/** The user an EXPIRATION in the window ended, unless they came back since. */
const expiredUserId = (
  event: MetricEvent,
  { lastRenewalTimeByUser }: HistoryIndex,
  inWindow: (event: MetricEvent) => boolean,
) => {
  const { userId } = event;

  if (event.type !== "EXPIRATION" || !userId || !inWindow(event)) return;

  const cameBack =
    (lastRenewalTimeByUser.get(userId) ?? -Infinity) > eventTime(event);

  return cameBack ? undefined : userId;
};

const countExpirations = (
  sorted: MetricEvent[],
  history: HistoryIndex,
  inWindow: (event: MetricEvent) => boolean,
) => {
  const churnedUsers = new Set<string>();
  const trialsExpiredUsers = new Set<string>();

  for (const event of sorted) {
    const userId = expiredUserId(event, history, inWindow);

    if (userId) {
      if (event.periodType === "TRIAL") trialsExpiredUsers.add(userId);
      else churnedUsers.add(userId);
    }
  }

  return { churned: churnedUsers.size, trialsExpired: trialsExpiredUsers.size };
};

const sumRevenue = (
  sorted: MetricEvent[],
  inWindow: (event: MetricEvent) => boolean,
): RevenueBreakdown => {
  const revenue: RevenueBreakdown = {
    totalUsd: 0,
    byProduct: {},
    byCurrency: {},
  };

  for (const event of sorted) {
    const { priceUsd } = event;

    if (
      REVENUE_EVENT_TYPES.has(event.type) &&
      inWindow(event) &&
      priceUsd !== null
    ) {
      const product = event.productId ?? "unknown";
      const currency = event.currency ?? "unknown";
      const bucket = (revenue.byCurrency[currency] ??= { amount: 0, usd: 0 });

      revenue.totalUsd += priceUsd;
      revenue.byProduct[product] = (revenue.byProduct[product] ?? 0) + priceUsd;
      bucket.amount += event.price ?? 0;
      bucket.usd += priceUsd;
    }
  }

  return {
    totalUsd: round(revenue.totalUsd),
    byProduct: Object.fromEntries(
      Object.entries(revenue.byProduct).map(([key, value]) => [
        key,
        round(value),
      ]),
    ),
    byCurrency: Object.fromEntries(
      Object.entries(revenue.byCurrency).map(([key, value]) => [
        key,
        { amount: round(value.amount), usd: round(value.usd) },
      ]),
    ),
  };
};

/**
 * Everything that needs a user's history, not just a count: who is active,
 * what they pay, who is new and who left. Computed in memory from the events up
 * to the end of the window. The table holds one row per webhook, so even years
 * of a small app fit comfortably, and the rules are easier to read and test
 * here than as nested SQL.
 *
 * Events with no user (an anonymous or unknown `app_user_id`) are left out of
 * the per-user numbers, since there is nobody to say they are the same person
 * twice. Their money still counts in `revenueUsdInWindow`.
 */
const computeHistoryMetrics = (
  events: MetricEvent[],
  { from, to }: { from: Date; to: Date },
) => {
  const sorted = [...events].sort(byEventTime);
  const inWindow = (event: MetricEvent) =>
    event.createdAt >= from && event.createdAt <= to;

  const history = indexUserHistory(sorted);
  const { activeSubscribers, mrrUsd } = countActiveAndMrr(history, to);
  const { churned, trialsExpired } = countExpirations(
    sorted,
    history,
    inWindow,
  );

  return {
    activeSubscribers,
    mrrUsd: round(mrrUsd),
    revenueUsdInWindow: sumRevenue(sorted, inWindow),
    netNew: [...history.firstPurchaseByUser.values()].filter(inWindow).length,
    churned,
    trialsExpired,
  };
};

/**
 * Counts the subscription lifecycle for a window, from the events the
 * RevenueCat webhook has been appending. Answers the M2 questions the
 * RevenueCat dashboard cannot: how many trials we start, how many of them pay,
 * and how the paid ones end.
 */
export const getSubscriptionMetrics = async ({
  from,
  to,
  includeSandbox = false,
}: SubscriptionMetricsOptions): Promise<SubscriptionMetrics> => {
  // The window is on `createdAt`, the moment the webhook reached us, not on
  // `purchasedAt`. A CANCELLATION carries the *original* purchase date, so
  // filtering on it would file this month's cancellation under the month the
  // subscriber first paid.
  // `not` on a nullable column drops the null rows in SQL, and both columns
  // are nullable so an event type RevenueCat invents later still gets
  // recorded. Spelling the null case out keeps those rows in the counts.
  const notSandbox = {
    OR: [{ environment: { not: "SANDBOX" } }, { environment: null }],
  };
  const outsideATrial = {
    OR: [{ periodType: { not: "TRIAL" } }, { periodType: null }],
  };

  const scope = {
    createdAt: { gte: from, lte: to },
    AND: includeSandbox ? [] : [notSandbox],
  };

  const [
    history,
    trialStarts,
    trialConversions,
    renewals,
    expirations,
    refunds,
    allCancellations,
  ] = await Promise.all([
    // Everything up to the end of the window, not just inside it: "active",
    // "new" and "churned" are all questions about what came before.
    prisma.subscriptionEvent.findMany({
      where: {
        createdAt: { lte: to },
        type: { in: [...STATE_EVENT_TYPES, ...REVENUE_EVENT_TYPES] },
        AND: includeSandbox ? [] : [notSandbox],
      },
      select: {
        eventId: true,
        type: true,
        userId: true,
        productId: true,
        periodType: true,
        price: true,
        currency: true,
        priceUsd: true,
        purchasedAt: true,
        expirationAt: true,
        cancelReason: true,
        createdAt: true,
        raw: true,
      },
    }),
    prisma.subscriptionEvent.count({
      where: { ...scope, type: "INITIAL_PURCHASE", periodType: "TRIAL" },
    }),
    prisma.subscriptionEvent.count({
      where: {
        ...scope,
        type: "RENEWAL",
        // RevenueCat's documented conversion signal: `is_trial_conversion` is
        // "whether the previous period was a free trial", and it is sent on
        // RENEWAL only. Comparing period types across a user's own history
        // would miss the subscribers who trialled before we started logging.
        raw: { path: ["is_trial_conversion"], equals: true },
      },
    }),
    prisma.subscriptionEvent.count({
      // Every renewal that is not another free trial period is money in:
      // INTRO, PROMOTIONAL and PREPAID all bill the subscriber.
      where: { ...scope, type: "RENEWAL", ...outsideATrial },
    }),
    prisma.subscriptionEvent.count({
      where: { ...scope, type: "EXPIRATION" },
    }),
    prisma.subscriptionEvent.count({
      where: {
        ...scope,
        type: "CANCELLATION",
        cancelReason: { in: REFUND_CANCEL_REASONS },
      },
    }),
    prisma.subscriptionEvent.count({
      where: { ...scope, type: "CANCELLATION" },
    }),
  ]);

  const autoRenewOff = allCancellations - refunds;

  return {
    trialStarts,
    // A subset of `renewals`: a converting renewal bills the subscriber too.
    trialConversions,
    renewals,
    cancellations: autoRenewOff,
    expirations,
    refunds,
    autoRenewOff,
    ...computeHistoryMetrics(history, { from, to }),
    trialToPaidRate:
      trialStarts > 0 ? round(trialConversions / trialStarts, 4) : null,
  };
};
