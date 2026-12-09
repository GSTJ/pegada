import type { Prisma } from "@prisma/client";

import prisma from "@pegada/database";
import { Language } from "@pegada/shared/i18n/types/types";

import { PushNotificationService } from "./push-notification-service";
import { TranslationService } from "./translation-service";
import {
  claimTrialReminder,
  formatPrice,
  isDaytimeFor,
  releaseTrialReminder,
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

// 12:00 in America/Sao_Paulo, the clock a user without coordinates is read on.
const NOW = new Date("2026-12-09T15:00:00.000Z");
const PUSH_TOKEN = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]";
const PRODUCT_ID = "pegada_premium_annual";
const NO_PRICE_EN =
  "You'll be charged for Premium when it ends unless you cancel before then, in Settings > Subscriptions.";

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
  countryCode?: string;
  raw?: Prisma.InputJsonObject;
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
      raw: input.raw ?? { country_code: input.countryCode ?? "BR" },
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

/**
 * A real paid first purchase of the same product, which is where the price
 * comes from. A year long by default, which is what the annual product is.
 */
const seedPaidPrice = (
  price: number,
  currency = "BRL",
  environment = "PRODUCTION",
  { days = 365, ...rest }: EventInput & { days?: number } = {},
) => {
  const purchasedAt = hoursFromNow(-24 * 30);

  return seedEvent(null, {
    periodType: "NORMAL",
    price,
    currency,
    environment,
    purchasedAt,
    expirationAt: new Date(purchasedAt.getTime() + days * 24 * 60 * 60 * 1000),
    ...rest,
  });
};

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
      deferred: 0,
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
      country_code: "BR",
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
      deferred: 0,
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

    const amount = formatPrice(199.9, "BRL", Language.PtBr);
    expect(amount).toMatch(/199,90/);
    const price = `${amount}/ano`;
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

    const amount = formatPrice(199.9, "BRL", Language.EnUs);
    expect(amount).toMatch(/199\.90/);
    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Your Premium trial ends in 2 days",
        body: `You'll be charged ${amount}/year when it ends unless you cancel before then, in Settings > Subscriptions.`,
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
        body: expect.stringContaining(
          "cancel before then, in Google Play > Subscriptions.",
        ),
      }),
    );
  });

  it("does not invent a price when there is no paid purchase to read it from", async () => {
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        body: NO_PRICE_EN,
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
        body: NO_PRICE_EN,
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

describe("price lookup", () => {
  const sentBody = () =>
    enqueuePushNotification.mock.calls[0]?.[0]?.body as string;

  it("states a monthly period after the price, in the user's language", async () => {
    await seedPaidPrice(29.9, "BRL", "PRODUCTION", { days: 30 });
    const user = await seedUser({ language: Language.PtBr });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    expect(sentBody()).toContain(
      `${formatPrice(29.9, "BRL", Language.PtBr)}/mês`,
    );
  });

  it("leaves the price out when the period is not a month or a year", async () => {
    await seedPaidPrice(9.9, "BRL", "PRODUCTION", { days: 7 });
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    expect(sentBody()).toBe(NO_PRICE_EN);
  });

  it("does not read a price from a renewal, which can carry a grandfathered amount", async () => {
    await seedPaidPrice(49.9, "BRL", "PRODUCTION", { type: "RENEWAL" });
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id);

    await TrialReminderService.run(NOW);

    expect(sentBody()).toBe(NO_PRICE_EN);
  });

  it("only reads a price from the same storefront country as the trial", async () => {
    await seedPaidPrice(199.9, "BRL", "PRODUCTION", { countryCode: "PT" });
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id, { countryCode: "BR" });

    await TrialReminderService.run(NOW);

    expect(sentBody()).toBe(NO_PRICE_EN);
  });

  it("prices the plan the user switched to, not the trial's", async () => {
    const annual = "pegada_premium_annual";
    const monthly = "pegada_premium_monthly";
    await seedPaidPrice(199.9, "BRL", "PRODUCTION", { productId: annual });
    await seedPaidPrice(29.9, "BRL", "PRODUCTION", {
      productId: monthly,
      days: 30,
    });
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id, { productId: annual });
    await seedEvent(user.id, {
      type: "PRODUCT_CHANGE",
      createdAt: hoursFromNow(-24),
      periodType: "TRIAL",
      productId: annual,
      raw: { country_code: "BR", new_product_id: monthly },
    });

    await TrialReminderService.run(NOW);

    expect(sentBody()).toContain(
      `${formatPrice(29.9, "BRL", Language.EnUs)}/month`,
    );
    expect(sentBody()).not.toContain("199");
  });

  it("falls back to the no price copy when the plan change names no product", async () => {
    await seedPaidPrice(199.9, "BRL");
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id);
    await seedEvent(user.id, {
      type: "PRODUCT_CHANGE",
      createdAt: hoursFromNow(-24),
      raw: { country_code: "BR", new_product_id: null },
    });

    await TrialReminderService.run(NOW);

    expect(sentBody()).toBe(NO_PRICE_EN);
  });

  it("falls back to the no price copy when nobody has paid for the new plan yet", async () => {
    await seedPaidPrice(199.9, "BRL");
    const user = await seedUser({ language: Language.EnUs });
    await seedEvent(user.id);
    await seedEvent(user.id, {
      type: "PRODUCT_CHANGE",
      createdAt: hoursFromNow(-24),
      raw: { country_code: "BR", new_product_id: "pegada_premium_weekly" },
    });

    await TrialReminderService.run(NOW);

    expect(sentBody()).toBe(NO_PRICE_EN);
  });
});

describe("selection filters in the query", () => {
  it("leaves out a trial that was already reminded", async () => {
    const user = await seedUser();
    const trial = await seedEvent(user.id);
    await claimTrialReminder(trial.id, NOW);

    await expect(selectTrialReminderCandidates(NOW)).resolves.toStrictEqual([]);
  });

  it("does not let reminded or cancelled trials use up the row cap", async () => {
    const [reminded, cancelled, waiting] = await Promise.all([
      seedUser(),
      seedUser(),
      seedUser(),
    ]);
    const done = await seedEvent(reminded.id, {
      expirationAt: hoursFromNow(37),
    });
    await claimTrialReminder(done.id, NOW);
    await seedEvent(cancelled.id, { expirationAt: hoursFromNow(37) });
    await seedEvent(cancelled.id, {
      type: "CANCELLATION",
      createdAt: hoursFromNow(-1),
    });
    await seedEvent(waiting.id, { expirationAt: hoursFromNow(59) });

    // The two earlier-ending trials are ahead of this one in the ordering and
    // would take both slots of a cap of two if they were filtered afterwards.
    const candidates = await selectTrialReminderCandidates(NOW, 1);

    expect(candidates.map(({ userId }) => userId)).toStrictEqual([waiting.id]);
  });
});

describe("quiet hours", () => {
  it("claims and sends nothing outside the user's daytime, then sends once it is daytime", async () => {
    // Longitude 0 reads the local hour straight off UTC.
    const user = await seedUser({ longitude: 0 });
    const trial = await seedEvent(user.id, { expirationAt: hoursFromNow(40) });

    const night = new Date("2026-12-09T03:00:00.000Z");
    const quiet = await TrialReminderService.run(night);

    expect(quiet).toStrictEqual({
      candidates: 1,
      sent: 0,
      alreadySent: 0,
      deferred: 1,
      failed: 0,
    });
    expect(enqueuePushNotification).not.toHaveBeenCalled();
    const unclaimed = await prisma.subscriptionEvent.findUnique({
      where: { id: trial.id },
    });
    expect(unclaimed?.raw).not.toHaveProperty("trialReminderSentAt");

    const day = new Date("2026-12-09T15:00:00.000Z");
    const loud = await TrialReminderService.run(day);

    expect(loud.sent).toBe(1);
    expect(enqueuePushNotification).toHaveBeenCalledTimes(1);
  });

  it.each([
    [9, false],
    [10, true],
    [20, true],
    [21, false],
  ])("local hour %i is daytime: %s", (hour, expected) => {
    const at = new Date(Date.UTC(2026, 11, 9, hour));

    expect(isDaytimeFor(0, at)).toBe(expected);
  });

  it("reads users without coordinates on America/Sao_Paulo time", () => {
    expect(isDaytimeFor(null, new Date("2026-12-09T13:00:00.000Z"))).toBe(true);
    expect(isDaytimeFor(null, new Date("2026-12-09T03:00:00.000Z"))).toBe(
      false,
    );
  });
});

describe("a failed hand off to the push queue", () => {
  it("gives the claim back, counts the failure and sends on the next run", async () => {
    const user = await seedUser();
    const trial = await seedEvent(user.id);
    enqueuePushNotification.mockRejectedValueOnce(new Error("queue is down"));

    const failed = await TrialReminderService.run(NOW);

    expect(failed).toMatchObject({ candidates: 1, sent: 0, failed: 1 });
    const stored = await prisma.subscriptionEvent.findUnique({
      where: { id: trial.id },
    });
    expect(stored?.raw).toStrictEqual({ country_code: "BR" });

    const retried = await TrialReminderService.run(hoursFromNow(1));

    expect(retried).toMatchObject({ sent: 1, failed: 0 });
    expect(enqueuePushNotification).toHaveBeenCalledTimes(2);
  });

  it("releases only the claim it took", async () => {
    const user = await seedUser();
    const trial = await seedEvent(user.id);
    await claimTrialReminder(trial.id, NOW);

    await releaseTrialReminder(trial.id, hoursFromNow(1));

    const stored = await prisma.subscriptionEvent.findUnique({
      where: { id: trial.id },
    });
    expect(stored?.raw).toHaveProperty("trialReminderSentAt");
  });
});

describe("formatPrice", () => {
  it("falls back to no price for a currency code Intl rejects", () => {
    expect(formatPrice(10, "not-a-currency", Language.EnUs)).toBeNull();
  });
});
