import prisma from "@pegada/database";
import { Language } from "@pegada/shared/i18n/types/types";

import { PushNotificationService } from "./push-notification-service";
import { TranslationService } from "./translation-service";
import {
  claimTrialReminder,
  formatPrice,
  selectTrialReminderCandidates,
  TrialReminderService,
} from "./trial-reminder-service";

jest.mock("./push-notification-service", () => ({
  PushNotificationService: {
    enqueuePushNotification: jest.fn(async () => undefined),
  },
}));

jest.mock("../shared/observability", () => ({
  observability: {
    enabled: false,
    disabledReason: "explicitly-disabled",
    capture: jest.fn(),
    captureError: jest.fn(),
    identify: jest.fn(),
    reset: jest.fn(),
    register: jest.fn(),
    flush: jest.fn(),
    shutdown: jest.fn(),
  },
  getPostHogNode: jest.fn(() => null),
}));

const enqueuePushNotification = jest.mocked(
  PushNotificationService.enqueuePushNotification,
);

const NOW = new Date("2026-12-09T12:00:00.000Z");
const PUSH_TOKEN = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]";
const PRODUCT_ID = "pegada_premium_annual";

const hoursFromNow = (hours: number) =>
  new Date(NOW.getTime() + hours * 60 * 60 * 1000);

let eventCounter = 0;

type EventInput = {
  type?: string;
  periodType?: string | null;
  expirationAt?: Date | null;
  createdAt?: Date;
  price?: number | null;
  currency?: string | null;
  store?: string;
  environment?: string;
  productId?: string | null;
  purchasedAt?: Date;
};

const seedEvent = (userId: string | null, input: EventInput = {}) => {
  eventCounter += 1;

  return prisma.subscriptionEvent.create({
    data: {
      eventId: `evt-${eventCounter}`,
      type: input.type ?? "INITIAL_PURCHASE",
      userId,
      productId: input.productId === undefined ? PRODUCT_ID : input.productId,
      periodType: input.periodType === undefined ? "TRIAL" : input.periodType,
      store: input.store ?? "APP_STORE",
      price: input.price === undefined ? 0 : input.price,
      currency: input.currency === undefined ? "BRL" : input.currency,
      purchasedAt: input.purchasedAt ?? hoursFromNow(-120),
      expirationAt:
        input.expirationAt === undefined
          ? hoursFromNow(48)
          : input.expirationAt,
      environment: input.environment ?? "PRODUCTION",
      raw: {},
      createdAt: input.createdAt ?? hoursFromNow(-120),
    },
  });
};

const seedUser = (overrides: Record<string, unknown> = {}) =>
  prisma.user.create({
    data: {
      email: `trial-${(eventCounter += 1)}@pegada.app`,
      pushToken: PUSH_TOKEN,
      language: Language.PtBr,
      ...overrides,
    },
  });

/** A real paid purchase of the same product, which is where the price comes from. */
const seedPaidPrice = (
  price: number,
  currency = "BRL",
  environment = "PRODUCTION",
) =>
  seedEvent(null, {
    periodType: "NORMAL",
    price,
    currency,
    environment,
    expirationAt: hoursFromNow(24 * 300),
  });

beforeEach(async () => {
  enqueuePushNotification.mockClear();
  await prisma.subscriptionEvent.deleteMany();
  await prisma.message.deleteMany();
  await prisma.match.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.image.deleteMany();
  await prisma.dog.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("selectTrialReminderCandidates", () => {
  it("selects a trial that ends in about two days", async () => {
    const user = await seedUser();
    const trial = await seedEvent(user.id);

    const candidates = await selectTrialReminderCandidates(NOW);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      eventId: trial.id,
      userId: user.id,
      pushToken: PUSH_TOKEN,
      productId: PRODUCT_ID,
      currency: "BRL",
    });
  });

  it("is idle when there is no trial at all", async () => {
    const user = await seedUser();
    await seedEvent(user.id, { periodType: "NORMAL", price: 99.9 });

    await expect(selectTrialReminderCandidates(NOW)).resolves.toStrictEqual([]);
    await expect(TrialReminderService.run(NOW)).resolves.toStrictEqual({
      candidates: 0,
      sent: 0,
      alreadySent: 0,
      failed: 0,
    });
    expect(enqueuePushNotification).not.toHaveBeenCalled();
  });

  it("holds the window at 36 hours (included) to 60 hours (excluded)", async () => {
    const [tooSoon, edgeIn, middle, edgeOut, tooLate] = await Promise.all(
      [1, 2, 3, 4, 5].map(() => seedUser()),
    );

    await Promise.all([
      seedEvent(tooSoon!.id, { expirationAt: hoursFromNow(35.9) }),
      seedEvent(edgeIn!.id, { expirationAt: hoursFromNow(36) }),
      seedEvent(middle!.id, { expirationAt: hoursFromNow(48) }),
      seedEvent(edgeOut!.id, { expirationAt: hoursFromNow(60) }),
      seedEvent(tooLate!.id, { expirationAt: hoursFromNow(96) }),
    ]);

    const candidates = await selectTrialReminderCandidates(NOW);

    expect(new Set(candidates.map(({ userId }) => userId))).toStrictEqual(
      new Set([edgeIn!.id, middle!.id]),
    );
  });

  it("ignores a purchase that is not a trial", async () => {
    const user = await seedUser();
    await seedEvent(user.id, { periodType: "NORMAL" });
    await seedEvent((await seedUser()).id, { periodType: "INTRO" });

    await expect(selectTrialReminderCandidates(NOW)).resolves.toStrictEqual([]);
  });

  it("ignores events that are not the start of a subscription", async () => {
    const user = await seedUser();
    await seedEvent(user.id, { type: "RENEWAL" });

    await expect(selectTrialReminderCandidates(NOW)).resolves.toStrictEqual([]);
  });

  it("skips a trial the user cancelled", async () => {
    const user = await seedUser();
    await seedEvent(user.id);
    await seedEvent(user.id, {
      type: "CANCELLATION",
      createdAt: hoursFromNow(-24),
    });

    await expect(selectTrialReminderCandidates(NOW)).resolves.toStrictEqual([]);
  });

  it("skips a trial that already expired", async () => {
    const user = await seedUser();
    await seedEvent(user.id);
    await seedEvent(user.id, {
      type: "EXPIRATION",
      createdAt: hoursFromNow(-1),
    });

    await expect(selectTrialReminderCandidates(NOW)).resolves.toStrictEqual([]);
  });

  it("reminds again-eligible users whose cancellation was undone", async () => {
    const user = await seedUser();
    await seedEvent(user.id);
    await seedEvent(user.id, {
      type: "CANCELLATION",
      createdAt: hoursFromNow(-48),
    });
    await seedEvent(user.id, {
      type: "UNCANCELLATION",
      createdAt: hoursFromNow(-24),
    });

    await expect(selectTrialReminderCandidates(NOW)).resolves.toHaveLength(1);
  });

  it("is not stopped by a cancellation from an earlier subscription", async () => {
    const user = await seedUser();
    await seedEvent(user.id, {
      type: "CANCELLATION",
      createdAt: hoursFromNow(-24 * 90),
    });
    await seedEvent(user.id);

    await expect(selectTrialReminderCandidates(NOW)).resolves.toHaveLength(1);
  });

  it("skips a trial a newer purchase superseded", async () => {
    const user = await seedUser();
    await seedEvent(user.id);
    await seedEvent(user.id, {
      periodType: "NORMAL",
      createdAt: hoursFromNow(-2),
    });

    await expect(selectTrialReminderCandidates(NOW)).resolves.toStrictEqual([]);
  });

  it("skips users nobody can reach", async () => {
    const [noToken, deadToken, deleted, unattributed] = await Promise.all([
      seedUser({ pushToken: null }),
      seedUser({ pushToken: "" }),
      seedUser({ deletedAt: new Date() }),
      seedUser(),
    ]);

    await Promise.all([
      seedEvent(noToken.id),
      seedEvent(deadToken.id),
      seedEvent(deleted.id),
      seedEvent(null),
    ]);
    expect(unattributed).toBeDefined();

    await expect(selectTrialReminderCandidates(NOW)).resolves.toStrictEqual([]);
  });
});

describe("claimTrialReminder", () => {
  it("is taken by exactly one of two overlapping runs", async () => {
    const user = await seedUser();
    const trial = await seedEvent(user.id);

    const results = await Promise.all([
      claimTrialReminder(trial.id, NOW),
      claimTrialReminder(trial.id, NOW),
      claimTrialReminder(trial.id, NOW),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);

    const stored = await prisma.subscriptionEvent.findUnique({
      where: { id: trial.id },
    });
    expect(stored?.raw).toStrictEqual({
      trialReminderSentAt: NOW.toISOString(),
    });
  });

  it("keeps the rest of the stored event intact", async () => {
    const user = await seedUser();
    const trial = await prisma.subscriptionEvent.create({
      data: {
        eventId: "evt-raw",
        type: "INITIAL_PURCHASE",
        userId: user.id,
        periodType: "TRIAL",
        expirationAt: hoursFromNow(48),
        raw: { id: "evt-raw", product_id: PRODUCT_ID },
      },
    });

    await claimTrialReminder(trial.id, NOW);

    const stored = await prisma.subscriptionEvent.findUnique({
      where: { id: trial.id },
    });
    expect(stored?.raw).toStrictEqual({
      id: "evt-raw",
      product_id: PRODUCT_ID,
      trialReminderSentAt: NOW.toISOString(),
    });
  });
});

describe("TrialReminderService.run", () => {
  const copy = (
    key:
      | "server:notification.trialReminder.title"
      | "server:notification.trialReminder.body",
    lng: Language,
    replace?: Record<string, unknown>,
  ): string => TranslationService.translate(key, { lng, replace });

  it("sends exactly one reminder however many times the cron runs", async () => {
    const user = await seedUser();
    await seedEvent(user.id);

    const first = await TrialReminderService.run(NOW);
    const second = await TrialReminderService.run(hoursFromNow(6));
    const third = await TrialReminderService.run(hoursFromNow(12));

    expect(first).toStrictEqual({
      candidates: 1,
      sent: 1,
      alreadySent: 0,
      failed: 0,
    });
    expect(second.sent).toBe(0);
    expect(third.sent).toBe(0);
    expect(enqueuePushNotification).toHaveBeenCalledTimes(1);
    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        to: PUSH_TOKEN,
        userId: user.id,
        pushKind: "trial_reminder",
      }),
    );
  });

  it("sends nothing for a cancelled trial", async () => {
    const user = await seedUser();
    await seedEvent(user.id);
    await seedEvent(user.id, {
      type: "CANCELLATION",
      createdAt: hoursFromNow(-1),
    });

    await TrialReminderService.run(NOW);

    expect(enqueuePushNotification).not.toHaveBeenCalled();
  });

  it("names the price in the user's currency and language", async () => {
    await seedPaidPrice(199.9, "BRL");
    const user = await seedUser({ language: Language.PtBr });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    const price = formatPrice(199.9, "BRL", Language.PtBr);
    expect(price).toMatch(/199,90/);
    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: copy("server:notification.trialReminder.title", Language.PtBr),
        body: copy("server:notification.trialReminder.body", Language.PtBr, {
          price,
        }),
      }),
    );
  });

  it("writes in the recipient's language, formatting the same price their way", async () => {
    await seedPaidPrice(199.9, "BRL");
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    const price = formatPrice(199.9, "BRL", Language.EnUs);
    expect(price).toMatch(/199\.90/);
    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Your Premium trial ends in 2 days",
        body: `You'll be charged ${price} unless you cancel in Settings.`,
      }),
    );
  });

  it("points Play Store trials at Google Play", async () => {
    await seedPaidPrice(199.9, "BRL");
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id, { store: "PLAY_STORE" });

    await TrialReminderService.run(NOW);

    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining("cancel in Google Play."),
      }),
    );
  });

  it("does not invent a price when there is no paid purchase to read it from", async () => {
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "You'll be charged for Premium unless you cancel in Settings.",
      }),
    );
  });

  it("never reads a price from a sandbox purchase, a discount or another currency", async () => {
    await seedPaidPrice(0.99, "BRL", "SANDBOX");
    await seedEvent(null, {
      periodType: "INTRO",
      price: 9.9,
      currency: "BRL",
    });
    await seedPaidPrice(39.9, "USD");
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "You'll be charged for Premium unless you cancel in Settings.",
      }),
    );
  });

  it("reads pt-BR for a user with no language and no country on file", async () => {
    const user = await seedUser({ language: null, country: null });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Seu teste do Premium termina em 2 dias",
      }),
    );
  });
});

describe("formatPrice", () => {
  it("falls back to no price for a currency code Intl rejects", () => {
    expect(formatPrice(10, "not-a-currency", Language.EnUs)).toBeNull();
  });
});
