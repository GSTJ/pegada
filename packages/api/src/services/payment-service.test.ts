const mockCaptureEvent = jest.fn();
const mockUpdateUserById = jest.fn();
const mockTransaction = jest.fn();
const mockFindUniqueOrThrow = jest.fn();
const mockFindUnique = jest.fn();
const mockFindMany = jest.fn();
const mockExecuteRaw = jest.fn();
const mockRecord = jest.fn();

jest.mock("../shared/analytics", () => ({
  captureEvent: (...args: unknown[]) => mockCaptureEvent(...args),
}));

// `subscription-event-service.ts` reaches `errors.ts` -> `observability.ts` ->
// the ESM-only `magic-observability/node`, which jest can't parse. Same mock
// the other service suites use.
jest.mock("../errors/errors", () => ({
  sendError: jest.fn(),
  logDebug: () => undefined,
  errorDebug: () => undefined,
}));

jest.mock("@pegada/database", () => ({
  __esModule: true,
  default: {
    $transaction: (...args: unknown[]) => mockTransaction(...args),
    user: {
      findUniqueOrThrow: (...args: unknown[]) => mockFindUniqueOrThrow(...args),
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
    $executeRaw: (...args: unknown[]) => mockExecuteRaw(...args),
  },
}));

// The log is what tells a first delivery from a retry. Real behaviour, against
// a real database, is covered in `payment-service-webhook.test.ts`; here it is
// a dial.
jest.mock("./subscription-event-service", () => ({
  ...jest.requireActual("./subscription-event-service"),
  SubscriptionEventService: {
    record: (...args: unknown[]) => mockRecord(...args),
  },
}));

jest.mock("./user-service", () => ({
  UserService: {
    updateUserById: (...args: unknown[]) => mockUpdateUserById(...args),
  },
}));

import type {
  Event,
  EventCancellation,
  EventExpiration,
  EventTransfer,
  SubscriptionLifecycleEvent,
} from "../types/revenuecat";

import { config } from "../shared/config";
import { LIFETIME_PREMIUM_UNTIL } from "./effective-plan";
import PaymentService, { SYNC_THROTTLE_MS } from "./payment-service";
import { RevenueCatSyncError } from "./revenuecat-sync-error";

/**
 * The `type` values the handler can actually be called with.
 *
 * Narrower than the exported `EventType`, which also lists `SUBSCRIBER_ALIAS`
 * — a type the `Event` union has no member for, so no payload of that type can
 * be constructed. Derived from `Event` rather than written out so a new webhook
 * member is a compile error here rather than a silently untested branch.
 */
type HandledEventType = Event["type"];

const EVERY_EVENT_TYPE: HandledEventType[] = [
  "TEST",
  "INITIAL_PURCHASE",
  "RENEWAL",
  "CANCELLATION",
  "UNCANCELLATION",
  "NON_RENEWING_PURCHASE",
  "SUBSCRIPTION_PAUSED",
  "EXPIRATION",
  "BILLING_ISSUE",
  "PRODUCT_CHANGE",
  "TRANSFER",
];

/**
 * One payload shape holding every field any member of the union can carry.
 *
 * RevenueCat sends a single JSON body and the union splits it by `type`, so no
 * member allows both `product_id` and `transferred_to`. A fixture builder has
 * to sit above that split; keeping the fields typed means a renamed field on
 * the real types still breaks this file.
 */
type EventFixture = Omit<Partial<SubscriptionLifecycleEvent>, "type"> &
  Partial<Pick<EventCancellation, "cancel_reason">> &
  Partial<Pick<EventExpiration, "expiration_reason">> &
  Partial<Pick<EventTransfer, "transferred_from" | "transferred_to">> & {
    type: HandledEventType;
  };

const EXPIRES_AT_MS = Date.UTC(2026, 0, 1);
const EXPIRES_AT_ISO = new Date(EXPIRES_AT_MS).toISOString();

const buildEvent = (overrides: EventFixture) =>
  ({
    id: "event-1",
    app_id: "app-1",
    app_user_id: "user-1",
    event_timestamp_ms: 0,
    store: "APP_STORE",
    environment: "PRODUCTION",
    product_id: "premium_monthly",
    period_type: "TRIAL",
    price: 12.99,
    price_in_purchased_currency: 19.9,
    currency: "BRL",
    expiration_at_ms: EXPIRES_AT_MS,
    transferred_from: [],
    transferred_to: [],
    ...overrides,
  }) as unknown as Event;

const service = new PaymentService();

const EVENT_AT_MS = Date.UTC(2026, 5, 1);

/** Every `Subscription Event` capture, leaving out the rejection rows. */
const capturedSubscriptionEvents = () =>
  mockCaptureEvent.mock.calls.filter(
    (call) => call[1] === "Subscription Event",
  );

const capturedRejections = () =>
  mockCaptureEvent.mock.calls
    .filter((call) => call[1] === "Subscription Webhook Rejected")
    .map((call) => call[2].reason);

/** The raw ordered `UPDATE` behind a plan change, as text plus its bindings. */
const writes = () =>
  mockExecuteRaw.mock.calls.map(
    ([sql]: [{ sql: string; values: unknown[] }]) => ({
      text: sql.sql.replaceAll(/\s+/g, " "),
      values: sql.values,
    }),
  );

const writeAt = (index: number) => {
  const write = writes()[index];
  if (!write) throw new Error(`No plan write at index ${index}`);

  return write;
};

beforeEach(() => {
  mockTransaction.mockImplementation((operations: Promise<unknown>[]) =>
    Promise.all(operations),
  );
  mockRecord.mockResolvedValue("new");
  mockExecuteRaw.mockResolvedValue(1);
  mockFindUnique.mockResolvedValue({ planEventAt: null });
  mockFindMany.mockReset();
  mockFindMany.mockResolvedValue([]);
});

describe("PaymentService.handleRevenueCatEvent", () => {
  it("captures a Subscription Event for every type RevenueCat can send", async () => {
    // Most of these change no plan at all, and those are exactly the ones that
    // answer "why did they leave" — so the capture sits before the switch.
    for (const type of EVERY_EVENT_TYPE) {
      // The assertion below reads the order the captures arrived in.
      // oxlint-disable-next-line no-await-in-loop -- so these run one at a time.
      await service.handleRevenueCatEvent({ event: buildEvent({ type }) });
    }

    expect(capturedSubscriptionEvents()).toHaveLength(EVERY_EVENT_TYPE.length);

    const capturedTypes = capturedSubscriptionEvents().map(
      (call) => call[2].type,
    );
    expect(capturedTypes).toEqual(EVERY_EVENT_TYPE);
  });

  it("sends the billing detail the revenue questions are asked in", async () => {
    await service.handleRevenueCatEvent({
      event: buildEvent({ type: "INITIAL_PURCHASE" }),
    });

    expect(mockCaptureEvent).toHaveBeenCalledWith(
      "user-1",
      "Subscription Event",
      expect.objectContaining({
        type: "INITIAL_PURCHASE",
        product_id: "premium_monthly",
        period_type: "TRIAL",
        price_usd: 12.99,
        price_in_purchased_currency: 19.9,
        currency: "BRL",
        store: "APP_STORE",
        environment: "PRODUCTION",
        expiration: EXPIRES_AT_ISO,
      }),
    );
  });

  it("reads a cancellation's reason and an expiration's under one key", async () => {
    await service.handleRevenueCatEvent({
      event: buildEvent({
        type: "CANCELLATION",
        cancel_reason: "UNSUBSCRIBE",
      }),
    });
    await service.handleRevenueCatEvent({
      event: buildEvent({
        type: "EXPIRATION",
        expiration_reason: "BILLING_ERROR",
      }),
    });

    const reasons = mockCaptureEvent.mock.calls.map(
      (call) => call[2].cancel_reason,
    );
    expect(reasons).toEqual(["UNSUBSCRIBE", "BILLING_ERROR"]);
  });

  it("leaves an event with no billing detail with nulls rather than undefined", async () => {
    await service.handleRevenueCatEvent({
      event: {
        type: "TEST",
        id: "event-1",
        app_id: "app-1",
        event_timestamp_ms: 0,
        store: "APP_STORE",
        environment: "SANDBOX",
      } as Event,
    });

    expect(mockCaptureEvent).toHaveBeenCalledWith(
      "",
      "Subscription Event",
      expect.objectContaining({
        type: "TEST",
        product_id: null,
        period_type: null,
        price_usd: null,
        price_in_purchased_currency: null,
        currency: null,
        expiration: null,
        cancel_reason: null,
      }),
    );
  });

  describe("granting premium", () => {
    const grantingTypes = [
      "INITIAL_PURCHASE",
      "RENEWAL",
      "UNCANCELLATION",
      "PRODUCT_CHANGE",
      "NON_RENEWING_PURCHASE",
    ] as const;

    it.each(grantingTypes)(
      "grants PREMIUM on %s with the premium entitlement",
      async (type) => {
        await service.handleRevenueCatEvent({
          event: buildEvent({
            type,
            entitlement_ids: ["premium"],
            event_timestamp_ms: EVENT_AT_MS,
          }),
        });

        expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
        expect(writeAt(0).values).toStrictEqual(
          expect.arrayContaining(["PREMIUM", new Date(EVENT_AT_MS)]),
        );
        expect(capturedRejections()).toStrictEqual([]);
      },
    );

    it("records the paid-through date the store reported", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "RENEWAL",
          entitlement_ids: ["premium"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const write = writeAt(0);
      expect(write.text).toContain('"premiumUntil" =');
      expect(write.values).toContainEqual(new Date(EXPIRES_AT_MS));
    });

    it("grants a non-renewing purchase as a lifetime, with the sentinel date", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "NON_RENEWING_PURCHASE",
          entitlement_ids: ["premium"],
          expiration_at_ms: null,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const write = writeAt(0);
      expect(write.text).toContain('"premiumUntil" =');
      expect(write.values).toContainEqual(LIFETIME_PREMIUM_UNTIL);
      expect(write.values).toContain("PREMIUM");
    });

    it("reads the deprecated singular entitlement_id when the list is absent", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "RENEWAL",
          entitlement_ids: null,
          entitlement_id: "premium",
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(writeAt(0).values).toContain("PREMIUM");
    });

    it("ignores anonymous purchasers", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "INITIAL_PURCHASE",
          app_user_id: "$RCAnonymousID:abc",
          entitlement_ids: ["premium"],
        }),
      });

      expect(mockExecuteRaw).not.toHaveBeenCalled();
      // Still captured: an anonymous purchase is revenue that happened.
      expect(capturedSubscriptionEvents()).toHaveLength(1);
    });
  });

  describe("never demoting on missing data", () => {
    const grantingTypes = [
      "INITIAL_PURCHASE",
      "RENEWAL",
      "UNCANCELLATION",
      "PRODUCT_CHANGE",
    ] as const;

    it.each(grantingTypes)(
      "keeps the plan on a %s with null entitlement_ids",
      async (type) => {
        await service.handleRevenueCatEvent({
          event: buildEvent({
            type,
            entitlement_ids: null,
            event_timestamp_ms: EVENT_AT_MS,
          }),
        });

        // Only the ordering mark moves, and only for a user who is already
        // PREMIUM. The plan itself is never written.
        expect(mockUpdateUserById).not.toHaveBeenCalled();
        expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
        expect(writeAt(0).text).not.toContain('SET "plan"');
        expect(writeAt(0).text).toContain('AND "plan" = ?::"PlanType"');
        expect(capturedRejections()).toStrictEqual(["missing_entitlements"]);
      },
    );

    it("still advances premiumUntil and the ordering mark for a premium user on a rejected renewal", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "RENEWAL",
          entitlement_ids: ["pro_cat"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const write = writeAt(0);
      expect(write.text).toContain('SET "planEventAt" = ?, "premiumUntil" = ?');
      expect(write.text).toContain('AND "plan" = ?::"PlanType"');
      expect(write.values).toStrictEqual([
        new Date(EVENT_AT_MS),
        new Date(EXPIRES_AT_MS),
        "user-1",
        new Date(EVENT_AT_MS),
        "PREMIUM",
      ]);
    });

    it("advances only the ordering mark when a rejected event names no expiry", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "RENEWAL",
          entitlement_ids: null,
          expiration_at_ms: null,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(writeAt(0).text).toContain('SET "planEventAt" = ? WHERE');
    });

    it("keeps the plan on an empty entitlement list", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "RENEWAL",
          entitlement_ids: [],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(writeAt(0).text).not.toContain('SET "plan"');
      expect(capturedRejections()).toStrictEqual(["missing_entitlements"]);
    });

    it("keeps the plan when the entitlements name something other than premium", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "RENEWAL",
          entitlement_ids: ["pro_cat"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(writeAt(0).text).not.toContain('SET "plan"');
      expect(capturedRejections()).toStrictEqual(["no_premium_entitlement"]);
    });

    it("changes nothing for an event with no usable timestamp", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "EXPIRATION",
          event_timestamp_ms: undefined,
        }),
      });

      expect(mockExecuteRaw).not.toHaveBeenCalled();
      expect(capturedRejections()).toStrictEqual(["invalid_timestamp"]);
    });
  });

  describe("lifecycle events that only record", () => {
    it.each([
      "CANCELLATION",
      "BILLING_ISSUE",
      "SUBSCRIPTION_PAUSED",
      "TEST",
    ] as const)("does not change the plan on %s", async (type) => {
      // A cancellation is a promise to leave at the end of the period, a
      // billing issue and a pause are still inside access the store has not
      // revoked. EXPIRATION says when it really ends.
      await service.handleRevenueCatEvent({
        event: buildEvent({ type, entitlement_ids: ["premium"] }),
      });

      expect(mockExecuteRaw).not.toHaveBeenCalled();
      expect(mockTransaction).not.toHaveBeenCalled();
      expect(mockUpdateUserById).not.toHaveBeenCalled();
      expect(capturedSubscriptionEvents()).toHaveLength(1);
    });
  });

  describe("refunds", () => {
    it("demotes on a CANCELLATION for a refund, skipping the paid-through guard", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "CANCELLATION",
          cancel_reason: "CUSTOMER_SUPPORT",
          expiration_at_ms: EXPIRES_AT_MS,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const write = writeAt(0);
      expect(write.text).toContain('"plan" = ?::"PlanType"');
      expect(write.text).not.toContain('"premiumUntil" <= ?');
      expect(write.values).toStrictEqual([
        "FREE",
        new Date(EVENT_AT_MS),
        new Date(EXPIRES_AT_MS),
        "user-1",
        new Date(EVENT_AT_MS),
      ]);
    });

    it("ends access now when a refund carries no expiry", async () => {
      jest.useFakeTimers().setSystemTime(new Date(EVENT_AT_MS + 5_000));

      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "CANCELLATION",
          cancel_reason: "CUSTOMER_SUPPORT",
          expiration_at_ms: null,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(writeAt(0).values).toContainEqual(new Date(EVENT_AT_MS + 5_000));

      jest.useRealTimers();
    });

    it("leaves an ordinary CANCELLATION alone", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "CANCELLATION",
          cancel_reason: "UNSUBSCRIBE",
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(mockExecuteRaw).not.toHaveBeenCalled();
    });
  });

  describe("ordering", () => {
    it("only writes when the event is newer than the user's last plan event", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "RENEWAL",
          entitlement_ids: ["premium"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const write = writeAt(0);
      expect(write.text).toContain(
        'WHERE "id" = ? AND ("planEventAt" IS NULL OR "planEventAt" < ?)',
      );
      expect(write.values).toContain("user-1");
      expect(write.values.filter((v) => v instanceof Date)).toContainEqual(
        new Date(EVENT_AT_MS),
      );
    });

    it("treats a stale event, which matches no row, as handled", async () => {
      mockExecuteRaw.mockResolvedValue(0);

      await expect(
        service.handleRevenueCatEvent({
          event: buildEvent({
            type: "EXPIRATION",
            event_timestamp_ms: EVENT_AT_MS,
          }),
        }),
      ).resolves.toBeUndefined();
    });

    it("skips a duplicate delivery whose plan change already landed", async () => {
      mockRecord.mockResolvedValue("duplicate");
      mockFindUnique.mockResolvedValue({ planEventAt: new Date(EVENT_AT_MS) });

      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "INITIAL_PURCHASE",
          entitlement_ids: ["premium"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(mockExecuteRaw).not.toHaveBeenCalled();
    });

    it("skips a duplicate that a newer event has already moved past", async () => {
      mockRecord.mockResolvedValue("duplicate");
      mockFindUnique.mockResolvedValue({
        planEventAt: new Date(EVENT_AT_MS + 5000),
      });

      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "EXPIRATION",
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(mockExecuteRaw).not.toHaveBeenCalled();
    });

    it("still applies a duplicate whose first attempt never reached the plan", async () => {
      // The log row was written, then the plan write threw and RevenueCat is
      // retrying. Skipping on the log alone would lose the purchase for good.
      mockRecord.mockResolvedValue("duplicate");
      mockFindUnique.mockResolvedValue({ planEventAt: null });

      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "INITIAL_PURCHASE",
          entitlement_ids: ["premium"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
    });

    it("applies the event when the log could not be read", async () => {
      mockRecord.mockResolvedValue("unrecorded");

      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "INITIAL_PURCHASE",
          entitlement_ids: ["premium"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
    });
  });

  describe("expiration", () => {
    it("downgrades on EXPIRATION", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "EXPIRATION",
          expiration_at_ms: null,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const write = writeAt(0);
      expect(write.values).toStrictEqual([
        "FREE",
        new Date(EVENT_AT_MS),
        "user-1",
        new Date(EVENT_AT_MS),
        LIFETIME_PREMIUM_UNTIL,
      ]);
      // No expiry on the event, so no paid-through condition and no change to
      // the date on file. Only the lifetime guard is left.
      expect(write.text).not.toContain('"premiumUntil" =');
      expect(write.text).not.toContain('"premiumUntil" <= ?');
      expect(write.text).toContain('"premiumUntil" < ?');
    });

    it("will not end a lifetime grant, with or without an expiry on the event", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "EXPIRATION",
          expiration_at_ms: null,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(writeAt(0).text).toContain(
        'AND ("premiumUntil" IS NULL OR "premiumUntil" < ?)',
      );
      expect(writeAt(0).values).toContainEqual(LIFETIME_PREMIUM_UNTIL);
    });

    it("demotes on a refund-triggered EXPIRATION whatever the paid-through date", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "EXPIRATION",
          expiration_reason: "CUSTOMER_SUPPORT",
          expiration_at_ms: EXPIRES_AT_MS,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const write = writeAt(0);
      expect(write.text).not.toContain('"premiumUntil" <= ?');
      expect(write.text).not.toContain('"premiumUntil" < ?');
      expect(write.values).toStrictEqual([
        "FREE",
        new Date(EVENT_AT_MS),
        new Date(EXPIRES_AT_MS),
        "user-1",
        new Date(EVENT_AT_MS),
      ]);
    });

    it("will not demote a user paid through a later date than the one expiring", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "EXPIRATION",
          expiration_at_ms: EXPIRES_AT_MS,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const write = writeAt(0);
      expect(write.text).toContain(
        'AND ("premiumUntil" IS NULL OR "premiumUntil" <= ?)',
      );
      expect(write.values).toContainEqual(new Date(EXPIRES_AT_MS + 60_000));
    });

    it("adds no paid-through condition when the event carries no expiry", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "EXPIRATION",
          expiration_at_ms: null,
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(writeAt(0).text).not.toContain('"premiumUntil" <= ?');
    });

    it("ignores an anonymous expiration", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "EXPIRATION",
          app_user_id: "$RCAnonymousID:abc",
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(mockExecuteRaw).not.toHaveBeenCalled();
    });
  });

  describe("transfers", () => {
    it("moves premium from the old account to the new one", async () => {
      const paidThrough = new Date(Date.UTC(2026, 8, 1));
      mockFindMany.mockResolvedValue([
        { plan: "PREMIUM", premiumUntil: paidThrough },
      ]);

      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "TRANSFER",
          transferred_from: ["old-user", "$RCAnonymousID:abc"],
          transferred_to: ["new-user"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      const demotion = writeAt(0);
      const grant = writeAt(1);
      expect(demotion.values).toStrictEqual([
        "FREE",
        new Date(EVENT_AT_MS),
        "old-user",
        new Date(EVENT_AT_MS),
      ]);
      expect(demotion.text).not.toContain('"premiumUntil"');
      // Without a RevenueCat key the new holder gets the source's own date.
      expect(grant.text).toContain('"premiumUntil" =');
      expect(grant.values).toStrictEqual([
        "PREMIUM",
        new Date(EVENT_AT_MS),
        paidThrough,
        "new-user",
        new Date(EVENT_AT_MS),
      ]);
    });

    it("grants nothing, without a key, when the account it came from was not paying", async () => {
      mockFindMany.mockResolvedValue([{ plan: "FREE", premiumUntil: null }]);

      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "TRANSFER",
          transferred_from: ["old-user"],
          transferred_to: ["new-user"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
      expect(writeAt(0).values).toContain("old-user");
    });

    describe("with a RevenueCat key", () => {
      const originalKey = config.REVENUECAT_SECRET_API_KEY;
      const mockFetch = jest.fn();
      const realFetch = global.fetch;

      beforeEach(() => {
        config.REVENUECAT_SECRET_API_KEY = "sk_test_key";
        global.fetch = mockFetch as unknown as typeof fetch;
        mockFetch.mockReset();
      });

      afterEach(() => {
        config.REVENUECAT_SECRET_API_KEY = originalKey;
        global.fetch = realFetch;
      });

      const transfer = () =>
        service.handleRevenueCatEvent({
          event: buildEvent({
            type: "TRANSFER",
            transferred_from: ["old-user"],
            transferred_to: ["new-user"],
            event_timestamp_ms: EVENT_AT_MS,
          }),
        });

      it("grants the receiver the real expiry RevenueCat reports", async () => {
        const expiry = new Date(Date.now() + 20 * 86_400_000);
        mockFetch.mockResolvedValue({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              subscriber: {
                entitlements: {
                  premium: { expires_date: expiry.toISOString() },
                },
              },
            }),
        });

        await transfer();

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(mockFetch.mock.calls[0]![0]).toContain("/subscribers/new-user");
        expect(writeAt(1).values).toStrictEqual([
          "PREMIUM",
          new Date(EVENT_AT_MS),
          expiry,
          "new-user",
          new Date(EVENT_AT_MS),
        ]);
      });

      it("does not grant a receiver whose entitlement is not active", async () => {
        mockFetch.mockResolvedValue({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ subscriber: { entitlements: {} } }),
        });

        await transfer();

        expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
        expect(writeAt(0).values).toContain("old-user");
      });

      it("writes nothing and throws when the lookup fails, so RevenueCat retries", async () => {
        mockFetch.mockResolvedValue({ ok: false, status: 503 });

        await expect(transfer()).rejects.toBeInstanceOf(RevenueCatSyncError);
        expect(mockExecuteRaw).not.toHaveBeenCalled();
      });
    });

    it("grants an anonymous-to-identified transfer on the event alone, with no date", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "TRANSFER",
          transferred_from: ["$RCAnonymousID:abc"],
          transferred_to: ["new-user"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(writeAt(0).values).toStrictEqual([
        "PREMIUM",
        new Date(EVENT_AT_MS),
        null,
        "new-user",
        new Date(EVENT_AT_MS),
      ]);
    });

    it("does not demote an account that is on both sides", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "TRANSFER",
          transferred_from: ["same-user"],
          transferred_to: ["same-user"],
          event_timestamp_ms: EVENT_AT_MS,
        }),
      });

      expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
      expect(writeAt(0).values).toContain("PREMIUM");
    });
  });
});

describe("PaymentService.syncFromRevenueCat", () => {
  const originalKey = config.REVENUECAT_SECRET_API_KEY;
  const mockFetch = jest.fn();
  const realFetch = global.fetch;
  let userCounter = 0;
  let userID: string;

  const subscriberResponse = (
    entitlements: Record<string, unknown>,
    status = 200,
  ) => ({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve({ subscriber: { entitlements } }),
  });

  const dbUser = (plan: "FREE" | "PREMIUM", premiumUntil: Date | null) => ({
    plan,
    premiumUntil,
  });

  beforeEach(() => {
    // A fresh id per test, because the throttle remembers ids for the life of
    // the module.
    userCounter += 1;
    userID = `sync-user-${userCounter}`;
    config.REVENUECAT_SECRET_API_KEY = "sk_test_key";
    global.fetch = mockFetch as unknown as typeof fetch;
    mockFetch.mockReset();
    mockFindUniqueOrThrow.mockReset();
    mockFindUniqueOrThrow.mockResolvedValue(dbUser("FREE", null));
  });

  afterEach(() => {
    config.REVENUECAT_SECRET_API_KEY = originalKey;
    global.fetch = realFetch;
    jest.useRealTimers();
  });

  it("asks RevenueCat about the session user with the bearer key", async () => {
    mockFetch.mockResolvedValue(subscriberResponse({}));

    await service.syncFromRevenueCat(userID);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`https://api.revenuecat.com/v1/subscribers/${userID}`);
    expect(init.headers).toMatchObject({ Authorization: "Bearer sk_test_key" });
  });

  it("url-encodes the user id so it cannot rewrite the path", async () => {
    mockFetch.mockResolvedValue(subscriberResponse({}));

    await service.syncFromRevenueCat("a/../b?x=1");

    expect(mockFetch.mock.calls[0][0]).toBe(
      "https://api.revenuecat.com/v1/subscribers/a%2F..%2Fb%3Fx%3D1",
    );
  });

  it("upgrades and records premiumUntil for an active entitlement", async () => {
    const future = new Date(Date.now() + 86_400_000);
    mockFetch.mockResolvedValue(
      subscriberResponse({
        premium: { expires_date: future.toISOString() },
      }),
    );

    mockFindUniqueOrThrow.mockResolvedValue(dbUser("PREMIUM", future));

    const result = await service.syncFromRevenueCat(userID);

    expect(writeAt(0).values).toStrictEqual(
      expect.arrayContaining(["PREMIUM", future]),
    );
    expect(result).toStrictEqual({
      plan: "PREMIUM",
      premiumUntil: future,
      source: "revenuecat",
    });
  });

  it("upgrades with the lifetime sentinel for a non-expiring entitlement", async () => {
    mockFetch.mockResolvedValue(
      subscriberResponse({ premium: { expires_date: null } }),
    );

    mockFindUniqueOrThrow.mockResolvedValue(
      dbUser("PREMIUM", LIFETIME_PREMIUM_UNTIL),
    );

    const result = await service.syncFromRevenueCat(userID);

    expect(writeAt(0).values).toContainEqual(LIFETIME_PREMIUM_UNTIL);
    expect(result).toMatchObject({
      plan: "PREMIUM",
      premiumUntil: LIFETIME_PREMIUM_UNTIL,
    });
  });

  it("keeps access through a billing grace period, and stores expires_date only", async () => {
    const grace = new Date(Date.now() + 3 * 86_400_000);
    const lapsed = new Date(Date.now() - 86_400_000).toISOString();
    mockFetch.mockResolvedValue(
      subscriberResponse({
        premium: {
          expires_date: lapsed,
          grace_period_expires_date: grace.toISOString(),
        },
      }),
    );

    await service.syncFromRevenueCat(userID);

    expect(writeAt(0).values).toContainEqual(new Date(lapsed));
    expect(writeAt(0).values).not.toContainEqual(grace);
  });

  it("changes nothing for an expired entitlement, and never demotes", async () => {
    const stillPaid = new Date(Date.now() + 1000);
    const justLapsed = new Date(Date.now() - 1000).toISOString();
    mockFindUniqueOrThrow.mockResolvedValue(dbUser("PREMIUM", stillPaid));
    mockFetch.mockResolvedValue(
      subscriberResponse({ premium: { expires_date: justLapsed } }),
    );

    const result = await service.syncFromRevenueCat(userID);

    expect(mockExecuteRaw).not.toHaveBeenCalled();
    expect(result.plan).toBe("PREMIUM");
    expect(result.source).toBe("revenuecat");
  });

  it("changes nothing when the subscriber has no premium entitlement", async () => {
    mockFetch.mockResolvedValue(subscriberResponse({}));

    const result = await service.syncFromRevenueCat(userID);

    expect(mockExecuteRaw).not.toHaveBeenCalled();
    expect(result).toStrictEqual({
      plan: "FREE",
      premiumUntil: null,
      source: "revenuecat",
    });
  });

  it("does not upgrade on an expires_date it cannot read", async () => {
    mockFetch.mockResolvedValue(
      subscriberResponse({ premium: { expires_date: "not a date" } }),
    );

    await service.syncFromRevenueCat(userID);

    expect(mockExecuteRaw).not.toHaveBeenCalled();
  });

  it("answers from the database, without fetching, when no key is set", async () => {
    config.REVENUECAT_SECRET_API_KEY = undefined;
    mockFindUniqueOrThrow.mockResolvedValue(dbUser("FREE", null));

    const result = await service.syncFromRevenueCat(userID);

    expect(mockFetch).not.toHaveBeenCalled();
    expect(result).toStrictEqual({
      plan: "FREE",
      premiumUntil: null,
      source: "db",
    });
  });

  it("never queries an anonymous RevenueCat id", async () => {
    await service.syncFromRevenueCat("$RCAnonymousID:abc");

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("throttles to one RevenueCat call per user per window", async () => {
    jest.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
    mockFetch.mockResolvedValue(subscriberResponse({}));

    await service.syncFromRevenueCat(userID);
    const throttled = await service.syncFromRevenueCat(userID);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(throttled.source).toBe("db");

    // Another user is not held up by this one.
    await service.syncFromRevenueCat(`${userID}-other`);
    expect(mockFetch).toHaveBeenCalledTimes(2);

    jest.setSystemTime(Date.now() + SYNC_THROTTLE_MS + 1);
    await service.syncFromRevenueCat(userID);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("throws a typed error on a RevenueCat 5xx, and writes nothing", async () => {
    mockFetch.mockResolvedValue(subscriberResponse({}, 503));

    await expect(service.syncFromRevenueCat(userID)).rejects.toMatchObject({
      name: "RevenueCatSyncError",
      status: 503,
    });
    expect(mockExecuteRaw).not.toHaveBeenCalled();
  });

  it("throws a typed error when the request itself fails", async () => {
    mockFetch.mockRejectedValue(new Error("socket hang up"));

    await expect(service.syncFromRevenueCat(userID)).rejects.toBeInstanceOf(
      RevenueCatSyncError,
    );
  });

  it("throws a typed error on a body that is not JSON", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.reject(new SyntaxError("Unexpected token")),
    });

    await expect(service.syncFromRevenueCat(userID)).rejects.toBeInstanceOf(
      RevenueCatSyncError,
    );
  });

  it("orders the write by RevenueCat's own clock, so a newer webhook wins", async () => {
    const requestDateMs = Date.UTC(2026, 5, 1, 12);
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          request_date_ms: requestDateMs,
          subscriber: { entitlements: { premium: { expires_date: null } } },
        }),
    });

    await service.syncFromRevenueCat(userID);

    const write = writeAt(0);
    expect(write.values).toContainEqual(new Date(requestDateMs));
    expect(write.text).toContain('"planEventAt" < ?');
  });
});
