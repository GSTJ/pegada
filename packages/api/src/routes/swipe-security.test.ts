import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import {
  AccountBlockedError,
  DogUnavailableError,
  DogProfileRequiredError,
} from "@pegada/shared/errors/errors";
import { Gender, PlanType } from "@prisma/client";

import { appRouter } from "../root";
import { DogService } from "../services/dog-service";
import { PushNotificationService } from "../services/push-notification-service";
import PaymentService from "../services/payment-service";
import { SwipeService } from "../services/swipe-service";
import { config } from "../shared/config";
import { createInnerTRPCContext } from "../trpc";

jest.mock("../services/push-notification-service", () => ({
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

jest.mock("superjson", () => ({
  __esModule: true,
  default: {
    serialize: (value: unknown) => value,
    deserialize: (value: unknown) => value,
  },
}));

const enqueuePushNotification = jest.mocked(
  PushNotificationService.enqueuePushNotification,
);

const callerFor = (userId: string) =>
  appRouter.createCaller(
    createInnerTRPCContext({ session: { user: { id: userId } } }),
  );

jest.setTimeout(30_000);

beforeAll(async () => {
  await prisma.breed.createMany({ data: breedData, skipDuplicates: true });
});

beforeEach(async () => {
  enqueuePushNotification.mockClear();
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

it("blocks a banned account but still lets it delete the account", async () => {
  const { user } = await generateFakeUserWithDog({ banned: true });
  const caller = callerFor(user.id);

  await expect(caller.swipe.all({ limit: 10 })).rejects.toMatchObject({
    code: "FORBIDDEN",
    message: AccountBlockedError.message,
  });

  await expect(caller.user.deleteMe()).resolves.toEqual({ ok: true });
  await expect(
    prisma.user.findUnique({ where: { id: user.id } }),
  ).resolves.toBeNull();
});

it("rejects self, banned, and deleted swipe targets without writing interests", async () => {
  const [requester, bannedTarget, removedTarget] = await Promise.all([
    generateFakeUserWithDog(),
    generateFakeUserWithDog({ banned: true }),
    generateFakeUserWithDog(),
  ]);

  await prisma.image.deleteMany({ where: { dogId: removedTarget.dog.id } });
  await prisma.dog.delete({ where: { id: removedTarget.dog.id } });
  await prisma.user.delete({ where: { id: removedTarget.user.id } });

  const caller = callerFor(requester.user.id);
  await Promise.all(
    [requester.dog.id, bannedTarget.dog.id, removedTarget.dog.id].map((id) =>
      expect(
        caller.swipe.swipe({ id, swipeType: "INTERESTED" }),
      ).rejects.toMatchObject({
        code: "NOT_FOUND",
        message: DogUnavailableError.message,
      }),
    ),
  );

  await expect(
    prisma.interest.count({ where: { requesterId: requester.dog.id } }),
  ).resolves.toBe(0);
});

it("serializes concurrent free likes at the daily limit", async () => {
  const requester = await generateFakeUserWithDog();
  const targets = await Promise.all(
    Array.from({ length: 12 }, () => generateFakeUserWithDog()),
  );
  const caller = callerFor(requester.user.id);

  const results = await Promise.allSettled(
    targets.map(({ dog }) =>
      caller.swipe.swipe({ id: dog.id, swipeType: "INTERESTED" }),
    ),
  );

  const fulfilled = results.filter(({ status }) => status === "fulfilled");
  const rejected = results.filter(({ status }) => status === "rejected");

  expect(fulfilled).toHaveLength(10);
  expect(rejected).toHaveLength(2);
  expect(rejected).toEqual([
    expect.objectContaining({
      reason: expect.objectContaining({ code: "TOO_MANY_REQUESTS" }),
    }),
    expect.objectContaining({
      reason: expect.objectContaining({ code: "TOO_MANY_REQUESTS" }),
    }),
  ]);
  await expect(
    prisma.interest.count({
      where: {
        requesterId: requester.dog.id,
        swipeType: { in: ["INTERESTED", "MAYBE"] },
      },
    }),
  ).resolves.toBe(10);
});

it("keeps the rolling quota after dislikes and dog replacement", async () => {
  const requester = await generateFakeUserWithDog();
  const targets = await Promise.all(
    Array.from({ length: 11 }, () => generateFakeUserWithDog()),
  );
  const caller = callerFor(requester.user.id);

  for (const { dog } of targets.slice(0, 10)) {
    // Keep each pair in order: the dislike must not erase the preceding like.
    // eslint-disable-next-line no-await-in-loop
    await caller.swipe.swipe({ id: dog.id, swipeType: "INTERESTED" });
    // eslint-disable-next-line no-await-in-loop
    await caller.swipe.swipe({ id: dog.id, swipeType: "NOT_INTERESTED" });
  }

  await DogService.deleteDog(requester.dog.id);
  await prisma.dog.create({
    data: {
      userId: requester.user.id,
      name: "Replacement",
      gender: Gender.MALE,
      images: {
        create: {
          position: 0,
          status: "APPROVED",
          url: "https://placedog.net/800/600",
        },
      },
    },
  });

  await expect(
    caller.swipe.swipe({
      id: targets[10]!.dog.id,
      swipeType: "INTERESTED",
    }),
  ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

  await expect(
    prisma.interest.count({
      where: {
        requesterId: requester.dog.id,
        swipeType: "NOT_INTERESTED",
        lastPositiveAt: { not: null },
      },
    }),
  ).resolves.toBe(10);
});

it("resets a legacy quota only after its tenth newest like expires", async () => {
  const requester = await generateFakeUserWithDog();
  const targets = await Promise.all(
    Array.from({ length: 11 }, () => generateFakeUserWithDog()),
  );
  const now = Date.now();
  const timestamps = targets.map(
    (_, index) => new Date(now - (index + 1) * 60 * 60 * 1000),
  );

  await prisma.interest.createMany({
    data: targets.map(({ dog }, index) => ({
      requesterId: requester.dog.id,
      responderId: dog.id,
      swipeType: "INTERESTED",
      lastPositiveAt: timestamps[index],
    })),
  });

  const quota = await new SwipeService({}).getRemainingDailyLikes({
    userId: requester.user.id,
  });

  expect(quota.remainingSwipes).toBe(0);
  expect(quota.likeLimitResetAt).toEqual(
    new Date(timestamps[9]!.getTime() + 24 * 60 * 60 * 1000),
  );
});

it("keeps one interest row for concurrent writes to the same pair", async () => {
  const [requester, responder] = await Promise.all([
    generateFakeUserWithDog(),
    generateFakeUserWithDog(),
  ]);
  const caller = callerFor(requester.user.id);

  await Promise.all(
    Array.from({ length: 8 }, () =>
      caller.swipe.swipe({
        id: responder.dog.id,
        swipeType: "INTERESTED",
      }),
    ),
  );

  await expect(
    prisma.interest.count({
      where: {
        requesterId: requester.dog.id,
        responderId: responder.dog.id,
      },
    }),
  ).resolves.toBe(1);
});

it("creates one match when both dogs like each other concurrently", async () => {
  const [first, second] = await Promise.all([
    generateFakeUserWithDog(undefined, {
      pushToken: "ExponentPushToken[first]",
    }),
    generateFakeUserWithDog(undefined, {
      pushToken: "ExponentPushToken[second]",
    }),
  ]);

  const responses = await Promise.all([
    callerFor(first.user.id).swipe.swipe({
      id: second.dog.id,
      swipeType: "INTERESTED",
    }),
    callerFor(second.user.id).swipe.swipe({
      id: first.dog.id,
      swipeType: "INTERESTED",
    }),
  ]);

  expect(responses.filter(({ match }) => Boolean(match))).toHaveLength(1);
  await expect(
    prisma.match.count({ where: { deletedAt: null } }),
  ).resolves.toBe(1);
});

it("keeps banned and self profiles out of the swipe deck and direct lookup", async () => {
  const [requester, visibleTarget, bannedTarget] = await Promise.all([
    generateFakeUserWithDog({ gender: Gender.MALE }),
    generateFakeUserWithDog({ gender: Gender.FEMALE }),
    generateFakeUserWithDog({ gender: Gender.FEMALE, banned: true }),
  ]);
  const caller = callerFor(requester.user.id);

  const results = await caller.swipe.all({ limit: 10 });
  expect(results.map(({ id }) => id)).toContain(visibleTarget.dog.id);
  expect(results.map(({ id }) => id)).not.toContain(requester.dog.id);
  expect(results.map(({ id }) => id)).not.toContain(bannedTarget.dog.id);

  await expect(
    caller.dog.get({ id: bannedTarget.dog.id }),
  ).rejects.toMatchObject({
    code: "NOT_FOUND",
    message: DogUnavailableError.message,
  });
});

/**
 * The ceiling is an environment variable, parsed once at boot, so it reaches
 * the swipe path on the next deploy. Both cases run the real mutation rather
 * than a stubbed quota, because the number has to hold at the point where a
 * like is actually written.
 */
describe("the configured free like limit", () => {
  const shippedLimit = config.FREE_DAILY_LIKE_LIMIT;

  afterEach(() => {
    config.FREE_DAILY_LIKE_LIMIT = shippedLimit;
  });

  /** Likes exactly `limit` dogs, and hands back one more nobody has liked. */
  const likeUpToTheCeiling = async (limit: number) => {
    config.FREE_DAILY_LIKE_LIMIT = limit;

    const requester = await generateFakeUserWithDog();
    const targets = await Promise.all(
      Array.from({ length: limit + 1 }, () => generateFakeUserWithDog()),
    );
    const caller = callerFor(requester.user.id);

    for (const { dog } of targets.slice(0, limit)) {
      // Sequential on purpose: the point is the count, not concurrency.
      // eslint-disable-next-line no-await-in-loop
      await caller.swipe.swipe({ id: dog.id, swipeType: "INTERESTED" });
    }

    return { caller, oneMore: targets[limit]!, requester };
  };

  it("refuses the fourth like when the ceiling is three", async () => {
    const { caller, oneMore, requester } = await likeUpToTheCeiling(3);

    await expect(
      caller.swipe.swipe({ id: oneMore.dog.id, swipeType: "INTERESTED" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS", likeLimit: 3 });

    await expect(
      prisma.interest.count({ where: { requesterId: requester.dog.id } }),
    ).resolves.toBe(3);
  });

  it("lets six through, and refuses the seventh, when the ceiling is six", async () => {
    const { caller, oneMore, requester } = await likeUpToTheCeiling(6);

    await expect(
      caller.swipe.swipe({ id: oneMore.dog.id, swipeType: "INTERESTED" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS", likeLimit: 6 });

    await expect(
      prisma.interest.count({ where: { requesterId: requester.dog.id } }),
    ).resolves.toBe(6);
  });

  it("reports the configured ceiling on the remaining quota", async () => {
    config.FREE_DAILY_LIKE_LIMIT = 25;
    const { user } = await generateFakeUserWithDog();

    await expect(
      new SwipeService({}).getRemainingDailyLikes({ userId: user.id }),
    ).resolves.toMatchObject({ likeLimit: 25, remainingSwipes: 25 });
  });
});

describe("the free like limit for a lapsed premium row", () => {
  const DAY = 24 * 60 * 60 * 1000;

  const quotaFor = async (premiumUntil: Date | null) => {
    const { user } = await generateFakeUserWithDog();
    await prisma.user.update({
      where: { id: user.id },
      data: { plan: PlanType.PREMIUM, premiumUntil },
    });

    return new SwipeService({}).getRemainingDailyLikes({ userId: user.id });
  };

  it("applies the free limit when premiumUntil is five days past", async () => {
    const quota = await quotaFor(new Date(Date.now() - 5 * DAY));

    expect(quota.remainingSwipes).toBe(quota.likeLimit);
  });

  it("stays unlimited inside the three day grace buffer", async () => {
    const quota = await quotaFor(new Date(Date.now() - DAY));

    expect(quota.remainingSwipes).toBe(Infinity);
  });

  it("stays unlimited for a PREMIUM row with no premiumUntil", async () => {
    const quota = await quotaFor(null);

    expect(quota.remainingSwipes).toBe(Infinity);
  });
});

describe("recovering a premium row that reads as lapsed", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const shippedLimit = config.FREE_DAILY_LIKE_LIMIT;
  const shippedKey = config.REVENUECAT_SECRET_API_KEY;

  afterEach(() => {
    config.FREE_DAILY_LIKE_LIMIT = shippedLimit;
    config.REVENUECAT_SECRET_API_KEY = shippedKey;
    jest.restoreAllMocks();
  });

  const lapsedUser = async () => {
    const created = await generateFakeUserWithDog();
    await prisma.user.update({
      where: { id: created.user.id },
      data: {
        plan: PlanType.PREMIUM,
        premiumUntil: new Date(Date.now() - 5 * DAY),
      },
    });

    return created;
  };

  it("syncs once and lets the swipe through when RevenueCat says they are paying", async () => {
    config.FREE_DAILY_LIKE_LIMIT = 1;
    config.REVENUECAT_SECRET_API_KEY = "sk_test";
    const requester = await lapsedUser();
    const [first, second] = await Promise.all([
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);
    const caller = callerFor(requester.user.id);

    // The first like fills the free ceiling of one.
    const sync = jest
      .spyOn(PaymentService.prototype, "syncFromRevenueCat")
      .mockResolvedValue({
        plan: PlanType.FREE,
        premiumUntil: null,
        source: "revenuecat",
      });
    await caller.swipe.swipe({ id: first.dog.id, swipeType: "INTERESTED" });

    // The renewal had landed at RevenueCat all along: the sync repairs the row.
    sync.mockImplementation(async (userId) => {
      await prisma.user.update({
        where: { id: userId },
        data: { premiumUntil: new Date(Date.now() + 20 * DAY) },
      });

      return {
        plan: PlanType.PREMIUM,
        premiumUntil: new Date(),
        source: "revenuecat",
      };
    });
    sync.mockClear();

    await expect(
      caller.swipe.swipe({ id: second.dog.id, swipeType: "INTERESTED" }),
    ).resolves.toBeDefined();
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith(requester.user.id);
  });

  it("still refuses the swipe when RevenueCat says they lapsed", async () => {
    config.FREE_DAILY_LIKE_LIMIT = 1;
    config.REVENUECAT_SECRET_API_KEY = "sk_test";
    const requester = await lapsedUser();
    const [first, second] = await Promise.all([
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);
    const caller = callerFor(requester.user.id);
    const sync = jest
      .spyOn(PaymentService.prototype, "syncFromRevenueCat")
      .mockResolvedValue({
        plan: PlanType.PREMIUM,
        premiumUntil: null,
        source: "db",
      });

    await caller.swipe.swipe({ id: first.dog.id, swipeType: "INTERESTED" });
    await expect(
      caller.swipe.swipe({ id: second.dog.id, swipeType: "INTERESTED" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(sync).toHaveBeenCalledWith(requester.user.id);
  });

  it("falls back to the effective plan when the sync throws, instead of failing the swipe", async () => {
    config.FREE_DAILY_LIKE_LIMIT = 1;
    config.REVENUECAT_SECRET_API_KEY = "sk_test";
    const requester = await lapsedUser();
    const [first, second] = await Promise.all([
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);
    const caller = callerFor(requester.user.id);
    jest
      .spyOn(PaymentService.prototype, "syncFromRevenueCat")
      .mockRejectedValue(new Error("RevenueCat is down"));

    await caller.swipe.swipe({ id: first.dog.id, swipeType: "INTERESTED" });
    await expect(
      caller.swipe.swipe({ id: second.dog.id, swipeType: "INTERESTED" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });

  it("does not call RevenueCat without the key, for in-date premium, or for free users", async () => {
    const sync = jest
      .spyOn(PaymentService.prototype, "syncFromRevenueCat")
      .mockResolvedValue({
        plan: PlanType.FREE,
        premiumUntil: null,
        source: "db",
      });
    const lapsed = await lapsedUser();
    const inDate = await generateFakeUserWithDog();
    await prisma.user.update({
      where: { id: inDate.user.id },
      data: {
        plan: PlanType.PREMIUM,
        premiumUntil: new Date(Date.now() + DAY),
      },
    });
    const free = await generateFakeUserWithDog();

    config.REVENUECAT_SECRET_API_KEY = undefined;
    await SwipeService.recoverLapsedPremium(lapsed.user.id);

    config.REVENUECAT_SECRET_API_KEY = "sk_test";
    await SwipeService.recoverLapsedPremium(inDate.user.id);
    await SwipeService.recoverLapsedPremium(free.user.id);

    expect(sync).not.toHaveBeenCalled();
  });
});

it("returns a coded prerequisite for an owner without a dog", async () => {
  const { user, dog } = await generateFakeUserWithDog();
  await prisma.image.deleteMany({ where: { dogId: dog.id } });
  await prisma.dog.delete({ where: { id: dog.id } });
  const caller = callerFor(user.id);
  await Promise.all(
    [
      () => caller.swipe.all({ limit: 10 }),
      () =>
        caller.swipe.swipe({ id: "missing-target", swipeType: "INTERESTED" }),
    ].map(async (request) => {
      await expect(request()).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        error_code: DogProfileRequiredError.error_code,
      });
    }),
  );
  expect(await prisma.interest.count()).toBe(0);
});
