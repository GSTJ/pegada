import type { Event } from "../types/revenuecat";

import prisma from "@pegada/database";
import { PlanType } from "@prisma/client";

import { sendError } from "../errors/errors";
import { captureEvent } from "../shared/analytics";
import { config } from "../shared/config";
import * as revenuecat from "./__fixtures__/revenuecat-events";
import PaymentService from "./payment-service";

/**
 * The webhook against a real database, because every guard in it is a
 * conditional `UPDATE` and a mocked client cannot say whether one matches.
 *
 * Time is spelled out per event (`T1` before `T2`) so each case reads as an
 * order of arrival against an order of occurrence, which is the whole bug
 * class: deliveries are late, repeated, and out of order.
 */
jest.mock("../errors/errors", () => ({
  sendError: jest.fn(),
  logDebug: () => undefined,
  errorDebug: () => undefined,
}));

jest.mock("../shared/analytics", () => ({ captureEvent: jest.fn() }));

const paymentService = new PaymentService();
const rejections = () =>
  jest
    .mocked(captureEvent)
    .mock.calls.filter((call) => call[1] === "Subscription Webhook Rejected")
    .map((call) => (call[2] as { reason: string }).reason);

const T1 = Date.UTC(2026, 5, 1);
const T2 = Date.UTC(2026, 5, 2);
const T3 = Date.UTC(2026, 5, 3);
const T4 = Date.UTC(2026, 5, 4);
const DAY = 24 * 60 * 60 * 1000;

const at = <E extends Event>(event: E, timestampMs: number): E => ({
  ...event,
  event_timestamp_ms: timestampMs,
});

const withExpiry = <E extends Event>(event: E, expiresAtMs: number | null): E =>
  ({ ...event, expiration_at_ms: expiresAtMs }) as E;

/** An event stamped with when it happened and when it says access ends. */
const stamped = <E extends Event>(
  event: E,
  timestampMs: number,
  expiresAtMs: number | null,
): E => withExpiry(at(event, timestampMs), expiresAtMs);

const deliver = (event: Event) =>
  paymentService.handleRevenueCatEvent(revenuecat.webhookPayload(event));

const seed = (
  email: string,
  data: {
    plan?: PlanType;
    premiumUntil?: Date | null;
    planEventAt?: Date | null;
  } = {},
) =>
  prisma.user.create({
    data: { email, plan: data.plan ?? PlanType.FREE, ...data },
  });

const read = (id: string) =>
  prisma.user.findUniqueOrThrow({
    where: { id },
    select: { plan: true, premiumUntil: true, planEventAt: true },
  });

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  jest.mocked(captureEvent).mockClear();
  jest.mocked(sendError).mockClear();
  await prisma.subscriptionEvent.deleteMany();
  await prisma.uploadGrant.deleteMany();
  await prisma.message.deleteMany();
  await prisma.match.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.image.deleteMany();
  await prisma.dog.deleteMany();
  await prisma.user.deleteMany();
});

describe("event ordering", () => {
  it("leaves the user PREMIUM when an older EXPIRATION arrives after a RENEWAL", async () => {
    const user = await seed("late-expiration@pegada.app");

    await deliver(at(revenuecat.renewal("evt_renewal", user.id), T2));
    await deliver(at(revenuecat.expiration("evt_expiration", user.id), T1));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
      planEventAt: new Date(T2),
    });
  });

  it("downgrades when the EXPIRATION really is the newest event", async () => {
    const user = await seed("expires@pegada.app", {
      plan: PlanType.PREMIUM,
      planEventAt: new Date(T1),
    });

    await deliver(at(revenuecat.expiration("evt_expiration", user.id), T2));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.FREE,
      planEventAt: new Date(T2),
    });
  });

  it("does not let a late RENEWAL resurrect an account a newer EXPIRATION ended", async () => {
    const user = await seed("late-renewal@pegada.app");

    await deliver(at(revenuecat.expiration("evt_expiration", user.id), T2));
    await deliver(at(revenuecat.renewal("evt_renewal", user.id), T1));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.FREE,
    });
  });

  it("lets a re-subscription after an EXPIRATION grant premium again", async () => {
    const user = await seed("resubscribes@pegada.app");

    await deliver(at(revenuecat.initialPurchase("evt_first", user.id), T1));
    await deliver(at(revenuecat.expiration("evt_expired", user.id), T2));
    await deliver(at(revenuecat.initialPurchase("evt_again", user.id), T3));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
  });

  it.each([
    ["in order", ["renewal", "expiration"]],
    ["reversed", ["expiration", "renewal"]],
  ] as const)(
    "settles on the newer event when both land at once, %s",
    async (_label, order) => {
      const user = await seed(`race-${_label}@pegada.app`);
      const events = {
        // The RENEWAL is newer, so premium is the only correct outcome.
        renewal: at(revenuecat.renewal("evt_race_renewal", user.id), T2),
        expiration: at(
          revenuecat.expiration("evt_race_expiration", user.id),
          T1,
        ),
      };

      await Promise.all(order.map((name) => deliver(events[name])));

      await expect(read(user.id)).resolves.toMatchObject({
        plan: PlanType.PREMIUM,
      });
    },
  );

  it("ignores a second event stamped the same millisecond", async () => {
    const user = await seed("same-ms@pegada.app");

    await deliver(at(revenuecat.renewal("evt_a", user.id), T1));
    await deliver(at(revenuecat.expiration("evt_b", user.id), T1));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
  });

  it("never moves the paid-through date backwards on an older RENEWAL", async () => {
    const user = await seed("date-order@pegada.app");

    const newer = revenuecat.renewal("evt_new", user.id);
    const older = revenuecat.renewal("evt_old", user.id);

    await deliver(stamped(newer, T3, T3 + 30 * DAY));
    await deliver(stamped(older, T2, T2 + 30 * DAY));

    await expect(read(user.id)).resolves.toMatchObject({
      premiumUntil: new Date(T3 + 30 * DAY),
    });
  });
});

describe("duplicate deliveries", () => {
  it("does not run the plan mutation again for a repeated INITIAL_PURCHASE", async () => {
    const user = await seed("duplicate@pegada.app");
    const event = at(revenuecat.initialPurchase("evt_dup", user.id), T1);
    const executeRaw = jest.spyOn(prisma, "$executeRaw");

    try {
      await deliver(event);
      expect(executeRaw).toHaveBeenCalledTimes(1);

      await deliver(event);
      await deliver(event);
      expect(executeRaw).toHaveBeenCalledTimes(1);
    } finally {
      executeRaw.mockRestore();
    }

    await expect(
      prisma.subscriptionEvent.count({ where: { eventId: "evt_dup" } }),
    ).resolves.toBe(1);
  });

  it("applies the retry when the first attempt logged the event but failed to write the plan", async () => {
    const user = await seed("retry-after-failure@pegada.app");
    const event = at(revenuecat.initialPurchase("evt_flaky", user.id), T1);
    const executeRaw = jest
      .spyOn(prisma, "$executeRaw")
      .mockRejectedValueOnce(new Error("connection reset"));

    try {
      await expect(deliver(event)).rejects.toThrow("connection reset");
      await expect(read(user.id)).resolves.toMatchObject({
        plan: PlanType.FREE,
      });

      // RevenueCat retries the same event id after our 500.
      await deliver(event);
    } finally {
      executeRaw.mockRestore();
    }

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
  });

  it("does not let a retried EXPIRATION undo the renewal that followed it", async () => {
    const user = await seed("retried-expiration@pegada.app");
    const expiration = at(revenuecat.expiration("evt_exp", user.id), T1);

    await deliver(expiration);
    await deliver(at(revenuecat.renewal("evt_renew", user.id), T2));
    await deliver(expiration);

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
  });
});

describe("entitlements", () => {
  it("keeps PREMIUM on a RENEWAL with null entitlement_ids", async () => {
    const user = await seed("null-entitlements@pegada.app", {
      plan: PlanType.PREMIUM,
    });

    await deliver(
      at(
        revenuecat.renewal("evt_null", user.id, {
          entitlement_ids: null,
          entitlement_id: null,
        }),
        T1,
      ),
    );

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
    expect(rejections()).toStrictEqual(["missing_entitlements"]);
  });

  it("reads the singular entitlement_id when the list is null", async () => {
    const user = await seed("legacy-field@pegada.app");

    await deliver(
      at(
        revenuecat.renewal("evt_legacy", user.id, {
          entitlement_ids: null,
          entitlement_id: "premium",
        }),
        T1,
      ),
    );

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
    expect(rejections()).toStrictEqual([]);
  });

  it("keeps PREMIUM on a RENEWAL that names a different entitlement", async () => {
    const user = await seed("other-entitlement@pegada.app", {
      plan: PlanType.PREMIUM,
    });

    await deliver(
      at(
        revenuecat.renewal("evt_other", user.id, {
          entitlement_ids: ["something_else"],
        }),
        T1,
      ),
    );

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
    expect(rejections()).toStrictEqual(["no_premium_entitlement"]);
  });
});

describe("lifecycle events", () => {
  it("restores PREMIUM on an UNCANCELLATION", async () => {
    const user = await seed("uncancels@pegada.app", {
      plan: PlanType.FREE,
      planEventAt: new Date(T1),
    });

    await deliver(at(revenuecat.uncancellation("evt_uncancel", user.id), T2));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
  });

  it.each([
    ["CANCELLATION", revenuecat.cancellation],
    ["BILLING_ISSUE", revenuecat.billingIssue],
    ["SUBSCRIPTION_PAUSED", revenuecat.subscriptionPaused],
  ] as const)(
    "leaves a PREMIUM user untouched on %s and still records it",
    async (type, build) => {
      const user = await seed(`record-only-${type}@pegada.app`, {
        plan: PlanType.PREMIUM,
        premiumUntil: new Date(T4),
        planEventAt: new Date(T1),
      });

      await deliver(at(build(`evt_${type}`, user.id), T2));

      await expect(read(user.id)).resolves.toStrictEqual({
        plan: PlanType.PREMIUM,
        premiumUntil: new Date(T4),
        planEventAt: new Date(T1),
      });
      await expect(
        prisma.subscriptionEvent.count({ where: { type } }),
      ).resolves.toBe(1);
    },
  );

  it("grants a PRODUCT_CHANGE and keeps access across a later EXPIRATION of the old product", async () => {
    const user = await seed("upgrades@pegada.app");

    const monthly = revenuecat.initialPurchase("evt_monthly", user.id);
    const yearly = revenuecat.productChange("evt_yearly", user.id);
    const monthlyGone = revenuecat.expiration("evt_monthly_gone", user.id);

    await deliver(stamped(monthly, T1, T1 + 30 * DAY));
    await deliver(stamped(yearly, T2, T2 + 365 * DAY));
    // The monthly product lapses on its own date, after the switch to yearly.
    await deliver(stamped(monthlyGone, T3, T1 + 30 * DAY));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
      premiumUntil: new Date(T2 + 365 * DAY),
    });
  });

  it("grants a NON_RENEWING_PURCHASE with no paid-through date", async () => {
    const user = await seed("lifetime@pegada.app", {
      premiumUntil: new Date(T1),
    });

    await deliver(
      at(revenuecat.nonRenewingPurchase("evt_lifetime", user.id), T2),
    );

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
      premiumUntil: null,
    });
  });

  it("still downgrades when the EXPIRATION is for the date on file", async () => {
    const user = await seed("true-expiry@pegada.app");

    const renewal = revenuecat.renewal("evt_renew", user.id);
    const expiration = revenuecat.expiration("evt_expire", user.id);

    await deliver(stamped(renewal, T1, T2));
    await deliver(stamped(expiration, T3, T2));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.FREE,
    });
  });
});

describe("transfers", () => {
  it("moves premium between accounts and ignores a replay", async () => {
    const [from, to] = await Promise.all([
      seed("transfer-from@pegada.app", { plan: PlanType.PREMIUM }),
      seed("transfer-to@pegada.app", { premiumUntil: new Date(T1) }),
    ]);
    const transfer = at(
      revenuecat.transfer("evt_transfer", [from.id], [to.id]),
      T2,
    );

    await deliver(transfer);
    await deliver(transfer);

    await expect(read(from.id)).resolves.toMatchObject({
      plan: PlanType.FREE,
    });
    await expect(read(to.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
      premiumUntil: null,
    });
  });

  it("does not apply a transfer older than what the account already saw", async () => {
    const [from, to] = await Promise.all([
      seed("transfer-old-from@pegada.app", {
        plan: PlanType.PREMIUM,
        planEventAt: new Date(T3),
      }),
      seed("transfer-old-to@pegada.app"),
    ]);

    await deliver(
      at(revenuecat.transfer("evt_old_transfer", [from.id], [to.id]), T2),
    );

    await expect(read(from.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
  });

  it("keeps an account named on both sides premium", async () => {
    const user = await seed("transfer-both@pegada.app", {
      plan: PlanType.PREMIUM,
    });

    await deliver(
      at(revenuecat.transfer("evt_both", [user.id], [user.id]), T1),
    );

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
  });
});

describe("a malformed event", () => {
  it("changes nothing when the event has no timestamp", async () => {
    const user = await seed("no-timestamp@pegada.app", {
      plan: PlanType.PREMIUM,
    });
    const event = {
      ...revenuecat.expiration("evt_no_ts", user.id),
      event_timestamp_ms: undefined,
    } as unknown as Event;

    await deliver(event);

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
    expect(rejections()).toStrictEqual(["invalid_timestamp"]);
  });

  it("does not report an error for a stale event", async () => {
    const user = await seed("stale@pegada.app", {
      plan: PlanType.PREMIUM,
      planEventAt: new Date(T3),
    });

    await deliver(at(revenuecat.expiration("evt_stale", user.id), T1));

    expect(sendError).not.toHaveBeenCalled();
  });
});

describe("syncFromRevenueCat against the webhook's ordering", () => {
  const originalKey = config.REVENUECAT_SECRET_API_KEY;
  const realFetch = global.fetch;

  afterEach(() => {
    config.REVENUECAT_SECRET_API_KEY = originalKey;
    global.fetch = realFetch;
  });

  const stubRevenueCat = (
    requestDateMs: number,
    expiresAtMs: number | null,
  ) => {
    config.REVENUECAT_SECRET_API_KEY = "sk_test";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          request_date_ms: requestDateMs,
          subscriber: {
            entitlements: {
              premium: {
                expires_date:
                  expiresAtMs === null
                    ? null
                    : new Date(expiresAtMs).toISOString(),
              },
            },
          },
        }),
    }) as unknown as typeof fetch;
  };

  it("upgrades a free user and stamps the snapshot time", async () => {
    const user = await seed("sync-upgrade@pegada.app");
    stubRevenueCat(T1, null);

    await expect(
      paymentService.syncFromRevenueCat(user.id),
    ).resolves.toStrictEqual({
      plan: PlanType.PREMIUM,
      premiumUntil: null,
      source: "revenuecat",
    });
    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
      planEventAt: new Date(T1),
    });
  });

  it("does not overwrite a webhook that is newer than its snapshot", async () => {
    const user = await seed("sync-stale@pegada.app", {
      plan: PlanType.FREE,
      planEventAt: new Date(T3),
    });
    stubRevenueCat(T1, null);

    await expect(
      paymentService.syncFromRevenueCat(user.id),
    ).resolves.toMatchObject({ plan: PlanType.FREE, source: "revenuecat" });
  });

  it("is not undone by an older EXPIRATION that arrives after it", async () => {
    const user = await seed("sync-then-expiration@pegada.app");
    stubRevenueCat(T2, null);

    await paymentService.syncFromRevenueCat(user.id);
    await deliver(at(revenuecat.expiration("evt_old_expiry", user.id), T1));

    await expect(read(user.id)).resolves.toMatchObject({
      plan: PlanType.PREMIUM,
    });
  });
});
