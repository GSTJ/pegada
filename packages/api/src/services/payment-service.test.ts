const mockCaptureEvent = jest.fn();
const mockUpdateUserById = jest.fn();
const mockTransaction = jest.fn();
const mockFindUniqueOrThrow = jest.fn();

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
    },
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

beforeEach(() => {
  mockTransaction.mockResolvedValue([]);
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

    expect(mockCaptureEvent).toHaveBeenCalledTimes(EVERY_EVENT_TYPE.length);

    const capturedTypes = mockCaptureEvent.mock.calls.map(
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

  describe("plan mutations, which this change must not touch", () => {
    it("does not downgrade on CANCELLATION", async () => {
      // A cancellation is a promise to leave at the end of the period. The
      // entitlement is still paid for until EXPIRATION says otherwise.
      await service.handleRevenueCatEvent({
        event: buildEvent({ type: "CANCELLATION" }),
      });

      expect(mockUpdateUserById).not.toHaveBeenCalled();
    });

    it("downgrades on EXPIRATION", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({ type: "EXPIRATION" }),
      });

      expect(mockUpdateUserById).toHaveBeenCalledWith("user-1", {
        plan: "FREE",
      });
    });

    it("upgrades on INITIAL_PURCHASE with the premium entitlement", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "INITIAL_PURCHASE",
          entitlement_ids: ["premium"],
        }),
      });

      expect(mockUpdateUserById).toHaveBeenCalledWith("user-1", {
        plan: "PREMIUM",
      });
    });

    it("ignores anonymous purchasers", async () => {
      await service.handleRevenueCatEvent({
        event: buildEvent({
          type: "INITIAL_PURCHASE",
          app_user_id: "$RCAnonymousID:abc",
        }),
      });

      expect(mockUpdateUserById).not.toHaveBeenCalled();
      // Still captured: an anonymous purchase is revenue that happened.
      expect(mockCaptureEvent).toHaveBeenCalledTimes(1);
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
    mockUpdateUserById.mockReset();
    mockFindUniqueOrThrow.mockReset();
    mockUpdateUserById.mockImplementation(
      (_id: string, data: { plan: string; premiumUntil: Date | null }) =>
        Promise.resolve(data),
    );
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

    const result = await service.syncFromRevenueCat(userID);

    expect(mockUpdateUserById).toHaveBeenCalledWith(userID, {
      plan: "PREMIUM",
      premiumUntil: future,
    });
    expect(result).toEqual({
      plan: "PREMIUM",
      premiumUntil: future,
      source: "revenuecat",
    });
  });

  it("upgrades with a null premiumUntil for a non-expiring entitlement", async () => {
    mockFetch.mockResolvedValue(
      subscriberResponse({ premium: { expires_date: null } }),
    );

    const result = await service.syncFromRevenueCat(userID);

    expect(mockUpdateUserById).toHaveBeenCalledWith(userID, {
      plan: "PREMIUM",
      premiumUntil: null,
    });
    expect(result).toMatchObject({ plan: "PREMIUM", premiumUntil: null });
  });

  it("keeps access through a billing grace period", async () => {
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

    expect(mockUpdateUserById).toHaveBeenCalledWith(userID, {
      plan: "PREMIUM",
      premiumUntil: grace,
    });
  });

  it("changes nothing for an expired entitlement, and never demotes", async () => {
    const stillPaid = new Date(Date.now() + 1000);
    const justLapsed = new Date(Date.now() - 1000).toISOString();
    mockFindUniqueOrThrow.mockResolvedValue(dbUser("PREMIUM", stillPaid));
    mockFetch.mockResolvedValue(
      subscriberResponse({ premium: { expires_date: justLapsed } }),
    );

    const result = await service.syncFromRevenueCat(userID);

    expect(mockUpdateUserById).not.toHaveBeenCalled();
    expect(result.plan).toBe("PREMIUM");
    expect(result.source).toBe("revenuecat");
  });

  it("changes nothing when the subscriber has no premium entitlement", async () => {
    mockFetch.mockResolvedValue(subscriberResponse({}));

    const result = await service.syncFromRevenueCat(userID);

    expect(mockUpdateUserById).not.toHaveBeenCalled();
    expect(result).toEqual({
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

    expect(mockUpdateUserById).not.toHaveBeenCalled();
  });

  it("answers from the database, without fetching, when no key is set", async () => {
    config.REVENUECAT_SECRET_API_KEY = undefined;
    mockFindUniqueOrThrow.mockResolvedValue(dbUser("FREE", null));

    const result = await service.syncFromRevenueCat(userID);

    expect(mockFetch).not.toHaveBeenCalled();
    expect(result).toEqual({ plan: "FREE", premiumUntil: null, source: "db" });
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
    expect(mockUpdateUserById).not.toHaveBeenCalled();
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
});
