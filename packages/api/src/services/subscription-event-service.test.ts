import type { Event } from "../types/revenuecat";

import prisma from "@pegada/database";
import { PlanType } from "@prisma/client";

import { sendError } from "../errors/errors";
import * as revenuecat from "./__fixtures__/revenuecat-events";
import PaymentService from "./payment-service";

// `errors.ts` pulls in `observability.ts` -> the ESM-only
// `magic-observability/node`, which jest can't parse. Same mock the other
// service suites use.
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

const reportedError = jest.mocked(sendError);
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

const seedSubscriber = (email: string, plan: PlanType = PlanType.PREMIUM) =>
  prisma.user.create({ data: { email, plan } });

describe("SubscriptionEventService log", () => {
  it("stores the documented fields of a purchase and attributes it to the user", async () => {
    const subscriber = await seedSubscriber("fields@pegada.app");

    await paymentService.handleRevenueCatEvent({
      event: revenuecat.initialPurchase("evt_fields", subscriber.id),
    });

    await expect(
      prisma.subscriptionEvent.findUniqueOrThrow({
        where: { eventId: "evt_fields" },
      }),
    ).resolves.toMatchObject({
      type: "INITIAL_PURCHASE",
      userId: subscriber.id,
      productId: revenuecat.PRODUCT_ID,
      periodType: "NORMAL",
      store: "APP_STORE",
      environment: "PRODUCTION",
      // What the subscriber paid, in their own currency, with RevenueCat's
      // USD conversion kept in its own column.
      price: revenuecat.PRICE_IN_CURRENCY,
      currency: "BRL",
      priceUsd: revenuecat.PRICE_USD,
      purchasedAt: new Date(revenuecat.PURCHASED_AT_MS),
      expirationAt: new Date(revenuecat.EXPIRATION_AT_MS),
      raw: expect.objectContaining({ id: "evt_fields" }),
    });
  });

  it("keeps the subscriber's email out of the stored payload", async () => {
    const subscriber = await seedSubscriber("attributes@pegada.app");

    await paymentService.handleRevenueCatEvent({
      event: revenuecat.initialPurchase("evt_attributes", subscriber.id, {
        subscriber_attributes: {
          $email: { value: "attributes@pegada.app", updated_at_ms: 1 },
        },
      }),
    });

    const { raw } = await prisma.subscriptionEvent.findUniqueOrThrow({
      where: { eventId: "evt_attributes" },
    });

    expect(raw).not.toHaveProperty("subscriber_attributes");
    expect(raw).toMatchObject({ product_id: revenuecat.PRODUCT_ID });
  });

  it("still applies the plan change when the log write fails", async () => {
    const subscriber = await seedSubscriber("log-down@pegada.app");
    const upsert = jest
      .spyOn(prisma.subscriptionEvent, "upsert")
      .mockRejectedValue(new Error("subscription log unavailable"));

    try {
      await paymentService.handleRevenueCatEvent({
        event: revenuecat.expiration("evt_log_down", subscriber.id),
      });
    } finally {
      upsert.mockRestore();
    }

    await expect(
      prisma.user.findUniqueOrThrow({ where: { id: subscriber.id } }),
    ).resolves.toMatchObject({ plan: PlanType.FREE });
    expect(reportedError).toHaveBeenCalled();
  });
});

describe("SubscriptionEventService paid-through date", () => {
  it("leaves the paid-through date alone when the store sends no expiry", async () => {
    const subscriber = await seedSubscriber("no-expiry@pegada.app");

    await paymentService.handleRevenueCatEvent({
      event: revenuecat.renewal("evt_no_expiry", subscriber.id, {
        expiration_at_ms: null,
      }),
    });

    await expect(
      prisma.user.findUniqueOrThrow({ where: { id: subscriber.id } }),
    ).resolves.toMatchObject({ premiumUntil: null });
  });
});
