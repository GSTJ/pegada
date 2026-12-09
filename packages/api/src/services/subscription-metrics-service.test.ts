import type { Event } from "../types/revenuecat";

import prisma from "@pegada/database";
import { PlanType } from "@prisma/client";

import * as revenuecat from "./__fixtures__/revenuecat-events";
import PaymentService from "./payment-service";
import { getSubscriptionMetrics } from "./subscription-metrics-service";

jest.mock("../errors/errors", () => ({
  sendError: jest.fn(),
  logDebug: () => undefined,
  errorDebug: () => undefined,
}));

// `payment-service.ts` also reports every webhook to product analytics, and
// that module reaches `observability.ts` -> the ESM-only
// `magic-observability/node` the same way `errors.ts` does.
jest.mock("../shared/analytics", () => ({
  captureEvent: jest.fn(),
}));

const paymentService = new PaymentService();

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.subscriptionEvent.deleteMany();
  await prisma.uploadGrant.deleteMany();
  await prisma.message.deleteMany();
  await prisma.match.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.image.deleteMany();
  await prisma.dog.deleteMany();
  await prisma.user.deleteMany();
});

const ingest = async (events: Event[]) => {
  for (const event of events) {
    // oxlint-disable-next-line no-await-in-loop -- The webhook delivers one event at a time, and the counts depend on that order.
    await paymentService.handleRevenueCatEvent({ event });
  }
};

/** Wide enough that everything the suite ingests falls inside it. */
const wholeWindow = {
  from: new Date(Date.now() - 60 * 60 * 1000),
  to: new Date(Date.now() + 60 * 60 * 1000),
};

describe("getSubscriptionMetrics", () => {
  it("counts the lifecycle of a mixed month", async () => {
    const subscriber = await prisma.user.create({
      data: { email: "metrics@pegada.app", plan: PlanType.PREMIUM },
    });

    await ingest([
      revenuecat.trialStart("evt_trial_1", subscriber.id),
      revenuecat.trialStart("evt_trial_2", subscriber.id),
      revenuecat.trialStart("evt_trial_3", subscriber.id),
      revenuecat.trialConversion("evt_conversion_1", subscriber.id),
      revenuecat.trialConversion("evt_conversion_2", subscriber.id),
      revenuecat.renewal("evt_renewal_1", subscriber.id),
      // An intro price is still a paying renewal.
      revenuecat.renewal("evt_renewal_intro", subscriber.id, {
        period_type: "INTRO",
      }),
      // A renewal into another trial period is not.
      revenuecat.renewal("evt_renewal_trial", subscriber.id, {
        period_type: "TRIAL",
      }),
      revenuecat.cancellation("evt_cancellation_1", subscriber.id),
      revenuecat.cancellation("evt_cancellation_2", subscriber.id),
      revenuecat.refund("evt_refund_1", subscriber.id),
      revenuecat.expiration("evt_expiration_1", subscriber.id),
      // Neither of these belongs in any of the six counts.
      revenuecat.billingIssue("evt_billing_1", subscriber.id),
      revenuecat.testEvent("evt_test_1"),
    ]);

    await expect(getSubscriptionMetrics(wholeWindow)).resolves.toMatchObject({
      trialStarts: 3,
      // The two conversions bill the subscriber, so they are counted in
      // `renewals` as well as here.
      trialConversions: 2,
      // Two conversions, one normal renewal and one intro renewal. The
      // renewal into another trial period is not money in.
      renewals: 4,
      cancellations: 2,
      expirations: 1,
      refunds: 1,
      // Same two subscribers as `cancellations`, under the name that says what
      // they are.
      autoRenewOff: 2,
      // Three trial starts, two of them converted.
      trialToPaidRate: 0.6667,
    });
  });

  it("leaves out events from outside the window", async () => {
    const subscriber = await prisma.user.create({
      data: { email: "window@pegada.app" },
    });

    await ingest([revenuecat.trialStart("evt_outside", subscriber.id)]);

    const lastMonth = {
      from: new Date("2026-07-01T00:00:00.000Z"),
      to: new Date("2026-07-31T23:59:59.999Z"),
    };

    await expect(getSubscriptionMetrics(lastMonth)).resolves.toMatchObject({
      trialStarts: 0,
      renewals: 0,
    });
  });

  it("leaves out sandbox events unless they are asked for", async () => {
    const subscriber = await prisma.user.create({
      data: { email: "sandbox@pegada.app" },
    });

    await ingest([
      revenuecat.initialPurchase("evt_sandbox", subscriber.id, {
        period_type: "TRIAL",
        environment: "SANDBOX",
      }),
      revenuecat.trialStart("evt_production", subscriber.id),
    ]);

    await expect(getSubscriptionMetrics(wholeWindow)).resolves.toMatchObject({
      trialStarts: 1,
    });
    await expect(
      getSubscriptionMetrics({ ...wholeWindow, includeSandbox: true }),
    ).resolves.toMatchObject({ trialStarts: 2 });
  });

  it("still counts an event that arrived without an environment", async () => {
    await prisma.subscriptionEvent.create({
      data: {
        eventId: "evt_no_environment",
        type: "EXPIRATION",
        environment: null,
        raw: {},
      },
    });

    await expect(getSubscriptionMetrics(wholeWindow)).resolves.toMatchObject({
      expirations: 1,
    });
  });

  it("returns zeroes when nothing happened", async () => {
    await expect(getSubscriptionMetrics(wholeWindow)).resolves.toStrictEqual({
      trialStarts: 0,
      trialConversions: 0,
      renewals: 0,
      cancellations: 0,
      expirations: 0,
      refunds: 0,
      autoRenewOff: 0,
      activeSubscribers: 0,
      mrrUsd: 0,
      revenueUsdInWindow: { totalUsd: 0, byProduct: {}, byCurrency: {} },
      netNew: 0,
      churned: 0,
      trialsExpired: 0,
      trialToPaidRate: null,
    });
  });
});

/**
 * The history metrics read each user's own timeline, so these rows are written
 * straight to the table with the dates spelled out. Going through the webhook
 * would stamp every row with "now" and make "before the window" unreachable.
 */
const MAY = {
  from: new Date("2026-05-01T00:00:00.000Z"),
  to: new Date("2026-05-31T23:59:59.999Z"),
};
const day = (iso: string) => new Date(`${iso}T12:00:00.000Z`).getTime();
const JUNE_15 = new Date("2026-06-15T12:00:00.000Z");
const APRIL_20 = new Date("2026-04-20T12:00:00.000Z");

type Row = {
  id: string;
  type: string;
  userId: string | null;
  /** When it happened: both RevenueCat's timestamp and our arrival time. */
  at: number;
  productId?: string;
  periodType?: string;
  price?: number | null;
  priceUsd?: number | null;
  currency?: string | null;
  purchasedAt?: Date;
  expirationAt?: Date | null;
  cancelReason?: string;
  environment?: string;
};

const insert = (row: Row) =>
  prisma.subscriptionEvent.create({
    data: {
      eventId: row.id,
      type: row.type,
      userId: row.userId,
      productId: row.productId ?? "premium_monthly",
      periodType: row.periodType ?? "NORMAL",
      price: row.price ?? null,
      priceUsd: row.priceUsd ?? null,
      currency: row.currency ?? null,
      purchasedAt: row.purchasedAt ?? null,
      expirationAt: row.expirationAt === undefined ? JUNE_15 : row.expirationAt,
      cancelReason: row.cancelReason ?? null,
      environment: row.environment ?? "PRODUCTION",
      createdAt: new Date(row.at),
      raw: { event_timestamp_ms: row.at },
    },
  });

const makeUser = async (name: string) =>
  (await prisma.user.create({ data: { email: `${name}@pegada.app` } })).id;

describe("getSubscriptionMetrics: active subscribers and MRR", () => {
  it("counts the latest event per user, and only while access runs", async () => {
    const [paying, lapsed, cancelled, refunded, expired, resubscribed] =
      await Promise.all(
        ["paying", "lapsed", "cancelled", "refunded", "expired", "back"].map(
          (name) => makeUser(name),
        ),
      );

    await Promise.all([
      insert({
        id: "paying",
        type: "INITIAL_PURCHASE",
        userId: paying!,
        at: day("2026-05-02"),
      }),
      // Latest event is a renewal, but its expiry is already behind us.
      insert({
        id: "lapsed",
        type: "RENEWAL",
        userId: lapsed!,
        at: day("2026-04-01"),
        expirationAt: APRIL_20,
      }),
      // Auto renew off is still access until the period ends.
      insert({
        id: "cancelled-1",
        type: "INITIAL_PURCHASE",
        userId: cancelled!,
        at: day("2026-05-03"),
      }),
      insert({
        id: "cancelled-2",
        type: "CANCELLATION",
        userId: cancelled!,
        at: day("2026-05-10"),
        cancelReason: "UNSUBSCRIBE",
      }),
      // A refund ends access now, whatever the expiry says.
      insert({
        id: "refunded-1",
        type: "INITIAL_PURCHASE",
        userId: refunded!,
        at: day("2026-05-03"),
      }),
      insert({
        id: "refunded-2",
        type: "CANCELLATION",
        userId: refunded!,
        at: day("2026-05-04"),
        cancelReason: "CUSTOMER_SUPPORT",
      }),
      // The expiration is the latest event.
      insert({
        id: "expired-1",
        type: "RENEWAL",
        userId: expired!,
        at: day("2026-05-03"),
      }),
      insert({
        id: "expired-2",
        type: "EXPIRATION",
        userId: expired!,
        at: day("2026-05-20"),
      }),
      // Expired, then came back: the newer purchase wins.
      insert({
        id: "back-1",
        type: "EXPIRATION",
        userId: resubscribed!,
        at: day("2026-05-05"),
      }),
      insert({
        id: "back-2",
        type: "INITIAL_PURCHASE",
        userId: resubscribed!,
        at: day("2026-05-25"),
      }),
      // A billing issue after the purchase must not hide it.
      insert({
        id: "paying-billing",
        type: "BILLING_ISSUE",
        userId: paying!,
        at: day("2026-05-15"),
      }),
      // No user to attribute it to: not a subscriber we can count twice.
      insert({
        id: "anonymous",
        type: "INITIAL_PURCHASE",
        userId: null,
        at: day("2026-05-06"),
      }),
    ]);

    const metrics = await getSubscriptionMetrics(MAY);

    // paying, cancelled and resubscribed.
    expect(metrics.activeSubscribers).toBe(3);
  });

  it("orders by RevenueCat's clock, not by when the webhook arrived", async () => {
    const user = await makeUser("late-expiration");

    // The expiration happened first but its webhook was delivered last.
    await prisma.subscriptionEvent.create({
      data: {
        eventId: "late-expiration",
        type: "EXPIRATION",
        userId: user,
        expirationAt: JUNE_15,
        environment: "PRODUCTION",
        createdAt: new Date(day("2026-05-20")),
        raw: { event_timestamp_ms: day("2026-05-02") },
      },
    });
    await insert({
      id: "renewal",
      type: "RENEWAL",
      userId: user,
      at: day("2026-05-10"),
    });

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      activeSubscribers: 1,
    });
  });

  it("normalizes each period to a month: weekly x 52/12, yearly / 12", async () => {
    const [monthly, yearly, weekly] = await Promise.all(
      ["mrr-monthly", "mrr-yearly", "mrr-weekly"].map((name) => makeUser(name)),
    );

    await Promise.all([
      insert({
        id: "m",
        type: "RENEWAL",
        userId: monthly!,
        at: day("2026-05-02"),
        productId: "premium_monthly",
        priceUsd: 7.99,
      }),
      insert({
        id: "y",
        type: "RENEWAL",
        userId: yearly!,
        at: day("2026-05-02"),
        productId: "premium_yearly",
        priceUsd: 39.99,
      }),
      insert({
        id: "w",
        type: "RENEWAL",
        userId: weekly!,
        at: day("2026-05-02"),
        productId: "premium_weekly",
        priceUsd: 1.99,
      }),
    ]);

    const { mrrUsd } = await getSubscriptionMetrics(MAY);

    // 7.99 + 39.99 / 12 + 1.99 * 52 / 12
    expect(mrrUsd).toBeCloseTo(7.99 + 39.99 / 12 + (1.99 * 52) / 12, 2);
  });

  it("falls back to the purchase-to-expiry span when the product id says nothing", async () => {
    const user = await makeUser("span");

    await insert({
      id: "span",
      type: "RENEWAL",
      userId: user,
      at: day("2026-05-02"),
      productId: "pegada_pro",
      priceUsd: 60,
      purchasedAt: new Date("2026-05-02T00:00:00.000Z"),
      expirationAt: new Date("2026-11-02T00:00:00.000Z"),
    });

    // About six months.
    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      mrrUsd: 10,
    });
  });

  it("adds a trial subscriber to the active count and nothing to MRR", async () => {
    const user = await makeUser("trialist");

    await insert({
      id: "trial",
      type: "INITIAL_PURCHASE",
      userId: user,
      at: day("2026-05-30"),
      productId: "premium_yearly",
      periodType: "TRIAL",
      priceUsd: 0,
    });

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      activeSubscribers: 1,
      mrrUsd: 0,
    });
  });

  it("prices a subscriber from their latest paid charge, not from the latest state event", async () => {
    const [cancelled, changed, converted] = await Promise.all(
      ["mrr-cancelled", "mrr-changed", "mrr-converted"].map((name) =>
        makeUser(name),
      ),
    );

    await Promise.all([
      // A CANCELLATION carries no charge of its own. They still pay 7.99.
      insert({
        id: "pc-1",
        type: "RENEWAL",
        userId: cancelled!,
        at: day("2026-05-02"),
        productId: "premium_monthly",
        priceUsd: 7.99,
      }),
      insert({
        id: "pc-2",
        type: "CANCELLATION",
        userId: cancelled!,
        at: day("2026-05-10"),
        productId: "premium_monthly",
        priceUsd: null,
        cancelReason: "UNSUBSCRIBE",
      }),
      // A PRODUCT_CHANGE is the latest state event with no price. The monthly
      // renewal before it is what they pay.
      insert({
        id: "pc-3",
        type: "RENEWAL",
        userId: changed!,
        at: day("2026-05-02"),
        productId: "premium_monthly",
        priceUsd: 7.99,
      }),
      insert({
        id: "pc-4",
        type: "PRODUCT_CHANGE",
        userId: changed!,
        at: day("2026-05-12"),
        productId: "premium_yearly",
        priceUsd: null,
      }),
      // Trial first, then the paid renewal: the trial is not what they pay.
      insert({
        id: "pc-5",
        type: "INITIAL_PURCHASE",
        userId: converted!,
        at: day("2026-05-02"),
        productId: "premium_yearly",
        periodType: "TRIAL",
        priceUsd: 0,
      }),
      insert({
        id: "pc-6",
        type: "RENEWAL",
        userId: converted!,
        at: day("2026-05-16"),
        productId: "premium_yearly",
        priceUsd: 39.99,
      }),
    ]);

    const metrics = await getSubscriptionMetrics(MAY);

    expect(metrics.activeSubscribers).toBe(3);
    expect(metrics.mrrUsd).toBeCloseTo(7.99 + 7.99 + 39.99 / 12, 2);
  });

  it("leaves a subscriber out of MRR when the period cannot be told", async () => {
    const user = await makeUser("unknown-period");

    await insert({
      id: "unknown",
      type: "RENEWAL",
      userId: user,
      at: day("2026-05-02"),
      productId: "mystery",
      priceUsd: 9.99,
      expirationAt: JUNE_15,
    });

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      activeSubscribers: 1,
      mrrUsd: 0,
    });
  });
});

describe("getSubscriptionMetrics: revenue", () => {
  it("splits money in during the window by product and by currency", async () => {
    const [a, b, c] = await Promise.all(
      ["rev-a", "rev-b", "rev-c"].map((name) => makeUser(name)),
    );

    await Promise.all([
      insert({
        id: "r1",
        type: "INITIAL_PURCHASE",
        userId: a!,
        at: day("2026-05-02"),
        productId: "premium_monthly",
        price: 19.9,
        currency: "BRL",
        priceUsd: 3.99,
      }),
      insert({
        id: "r2",
        type: "RENEWAL",
        userId: b!,
        at: day("2026-05-03"),
        productId: "premium_monthly",
        price: 7.99,
        currency: "USD",
        priceUsd: 7.99,
      }),
      insert({
        id: "r3",
        type: "RENEWAL",
        userId: c!,
        at: day("2026-05-04"),
        productId: "premium_yearly",
        price: 119.9,
        currency: "BRL",
        priceUsd: 23.98,
      }),
      // Outside the window, a proration, and a free trial: none of it counts.
      insert({
        id: "r4",
        type: "RENEWAL",
        userId: a!,
        at: day("2026-04-02"),
        productId: "premium_monthly",
        price: 19.9,
        currency: "BRL",
        priceUsd: 3.99,
      }),
      insert({
        id: "r5",
        type: "PRODUCT_CHANGE",
        userId: b!,
        at: day("2026-05-05"),
        productId: "premium_yearly",
        price: 39.99,
        currency: "USD",
        priceUsd: 39.99,
      }),
      insert({
        id: "r6",
        type: "INITIAL_PURCHASE",
        userId: c!,
        at: day("2026-05-06"),
        productId: "premium_yearly",
        periodType: "TRIAL",
        price: 0,
        currency: "BRL",
        priceUsd: 0,
      }),
    ]);

    const { revenueUsdInWindow } = await getSubscriptionMetrics(MAY);

    expect(revenueUsdInWindow).toStrictEqual({
      totalUsd: 35.96,
      byProduct: { premium_monthly: 11.98, premium_yearly: 23.98 },
      byCurrency: {
        BRL: { amount: 139.8, usd: 27.97 },
        USD: { amount: 7.99, usd: 7.99 },
      },
    });
  });

  it("leaves sandbox money out unless it is asked for", async () => {
    const user = await makeUser("rev-sandbox");

    await insert({
      id: "sandbox",
      type: "RENEWAL",
      userId: user,
      at: day("2026-05-02"),
      priceUsd: 5,
      price: 5,
      currency: "USD",
      environment: "SANDBOX",
    });

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      revenueUsdInWindow: { totalUsd: 0 },
    });
    await expect(
      getSubscriptionMetrics({ ...MAY, includeSandbox: true }),
    ).resolves.toMatchObject({ revenueUsdInWindow: { totalUsd: 5 } });
  });
});

describe("getSubscriptionMetrics: net new and churn", () => {
  it("counts a user once, by their first ever INITIAL_PURCHASE", async () => {
    const [fresh, returning, repeat] = await Promise.all(
      ["new-fresh", "new-returning", "new-repeat"].map((name) =>
        makeUser(name),
      ),
    );

    await Promise.all([
      insert({
        id: "n1",
        type: "INITIAL_PURCHASE",
        userId: fresh!,
        at: day("2026-05-02"),
      }),
      // First purchase was in March, so this one is not new.
      insert({
        id: "n2",
        type: "INITIAL_PURCHASE",
        userId: returning!,
        at: day("2026-03-02"),
      }),
      insert({
        id: "n3",
        type: "INITIAL_PURCHASE",
        userId: returning!,
        at: day("2026-05-12"),
      }),
      // Two purchases in the window is still one new subscriber.
      insert({
        id: "n4",
        type: "INITIAL_PURCHASE",
        userId: repeat!,
        at: day("2026-05-04"),
      }),
      insert({
        id: "n5",
        type: "INITIAL_PURCHASE",
        userId: repeat!,
        at: day("2026-05-20"),
      }),
      // A renewal is not a new subscriber.
      insert({
        id: "n6",
        type: "RENEWAL",
        userId: fresh!,
        at: day("2026-05-25"),
      }),
    ]);

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      netNew: 2,
    });
  });

  it("counts an expiration as churn only if the subscriber has not come back", async () => {
    const [gone, back, renewedAfter, lastMonth] = await Promise.all(
      ["churn-gone", "churn-back", "churn-renewed", "churn-last-month"].map(
        (name) => makeUser(name),
      ),
    );

    await Promise.all([
      insert({
        id: "c1",
        type: "EXPIRATION",
        userId: gone!,
        at: day("2026-05-10"),
      }),
      insert({
        id: "c2",
        type: "EXPIRATION",
        userId: back!,
        at: day("2026-05-10"),
      }),
      insert({
        id: "c3",
        type: "INITIAL_PURCHASE",
        userId: back!,
        at: day("2026-05-20"),
      }),
      // A renewal that predates the expiration does not undo it...
      insert({
        id: "c4",
        type: "RENEWAL",
        userId: renewedAfter!,
        at: day("2026-05-01"),
      }),
      insert({
        id: "c5",
        type: "EXPIRATION",
        userId: renewedAfter!,
        at: day("2026-05-15"),
      }),
      // ...and an expiration outside the window is last month's churn.
      insert({
        id: "c6",
        type: "EXPIRATION",
        userId: lastMonth!,
        at: day("2026-04-15"),
      }),
    ]);

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      expirations: 3,
      churned: 2,
    });
  });

  it("reports an expired free trial as trialsExpired, not as churn", async () => {
    const [trialist, payer, converted] = await Promise.all(
      ["trial-gone", "payer-gone", "trial-converted"].map((name) =>
        makeUser(name),
      ),
    );

    await Promise.all([
      insert({
        id: "t1",
        type: "INITIAL_PURCHASE",
        userId: trialist!,
        at: day("2026-05-02"),
        periodType: "TRIAL",
      }),
      insert({
        id: "t2",
        type: "EXPIRATION",
        userId: trialist!,
        at: day("2026-05-09"),
        periodType: "TRIAL",
      }),
      insert({
        id: "t3",
        type: "RENEWAL",
        userId: payer!,
        at: day("2026-05-02"),
      }),
      insert({
        id: "t4",
        type: "EXPIRATION",
        userId: payer!,
        at: day("2026-05-12"),
      }),
      // A trial expiry that was followed by a purchase is neither.
      insert({
        id: "t5",
        type: "EXPIRATION",
        userId: converted!,
        at: day("2026-05-09"),
        periodType: "TRIAL",
      }),
      insert({
        id: "t6",
        type: "INITIAL_PURCHASE",
        userId: converted!,
        at: day("2026-05-20"),
      }),
    ]);

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      expirations: 3,
      churned: 1,
      trialsExpired: 1,
    });
  });

  it("keeps autoRenewOff out of churn", async () => {
    const user = await makeUser("auto-renew-off");

    await insert({
      id: "off-1",
      type: "INITIAL_PURCHASE",
      userId: user,
      at: day("2026-05-02"),
    });
    await insert({
      id: "off-2",
      type: "CANCELLATION",
      userId: user,
      at: day("2026-05-12"),
      cancelReason: "UNSUBSCRIBE",
    });

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      autoRenewOff: 1,
      cancellations: 1,
      churned: 0,
      activeSubscribers: 1,
    });
  });
});

describe("getSubscriptionMetrics: trial to paid", () => {
  it("is conversions over starts, and null with no trials", async () => {
    const user = await makeUser("trial-rate");

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      trialToPaidRate: null,
    });

    await Promise.all([
      insert({
        id: "t1",
        type: "INITIAL_PURCHASE",
        userId: user,
        at: day("2026-05-02"),
        periodType: "TRIAL",
      }),
      insert({
        id: "t2",
        type: "INITIAL_PURCHASE",
        userId: user,
        at: day("2026-05-03"),
        periodType: "TRIAL",
      }),
      insert({
        id: "t3",
        type: "INITIAL_PURCHASE",
        userId: user,
        at: day("2026-05-04"),
        periodType: "TRIAL",
      }),
      insert({
        id: "t4",
        type: "INITIAL_PURCHASE",
        userId: user,
        at: day("2026-05-05"),
        periodType: "TRIAL",
      }),
    ]);
    await prisma.subscriptionEvent.create({
      data: {
        eventId: "t5",
        type: "RENEWAL",
        userId: user,
        environment: "PRODUCTION",
        createdAt: new Date(day("2026-05-12")),
        raw: {
          event_timestamp_ms: day("2026-05-12"),
          is_trial_conversion: true,
        },
      },
    });

    await expect(getSubscriptionMetrics(MAY)).resolves.toMatchObject({
      trialStarts: 4,
      trialConversions: 1,
      trialToPaidRate: 0.25,
    });
  });
});
