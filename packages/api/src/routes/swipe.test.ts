import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import { Gender, PlanType } from "@prisma/client";

import { appRouter } from "../root";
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

jest.setTimeout(30_000);

const callerFor = (userId: string) =>
  appRouter.createCaller(
    createInnerTRPCContext({ session: { user: { id: userId } } }),
  );

beforeAll(async () => {
  await prisma.breed.createMany({ data: breedData, skipDuplicates: true });
});

beforeEach(async () => {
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

describe("swipe.deck", () => {
  it("returns the page with its meta, and swipe.all keeps returning a bare list", async () => {
    const viewer = await generateFakeUserWithDog(
      { gender: Gender.MALE, preferredMaxDistance: 25 },
      { latitude: 10, longitude: 20, city: "Ribeirão Preto" },
    );
    const neighbour = await generateFakeUserWithDog(
      { gender: Gender.FEMALE },
      { latitude: 10.05, longitude: 20 },
    );
    const caller = callerFor(viewer.user.id);

    const deck = await caller.swipe.deck({ limit: 10 });
    const all = await caller.swipe.all({ limit: 10 });

    expect(deck.items.map(({ id }) => id)).toEqual([neighbour.dog.id]);
    expect(deck.meta).toEqual({
      city: "Ribeirão Preto",
      farthestServedKm: expect.any(Number),
      preferredRadiusKm: 25,
      reachedAnywhere: true,
      reason: "sparse",
      supply: { within10km: 1, within25km: 1, within50km: 1 },
    });
    expect(Array.isArray(all)).toBe(true);
    expect(all).toEqual(deck.items);
  });

  it("asks for a dog profile first, like swipe.all", async () => {
    const { user, dog } = await generateFakeUserWithDog();
    await prisma.image.deleteMany({ where: { dogId: dog.id } });
    await prisma.dog.delete({ where: { id: dog.id } });

    await expect(
      callerFor(user.id).swipe.deck({ limit: 10 }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
});

describe("swipe.remainingLikes", () => {
  const shippedLimit = config.FREE_DAILY_LIKE_LIMIT;

  afterEach(() => {
    config.FREE_DAILY_LIKE_LIMIT = shippedLimit;
  });

  it("reads the allowance for the first paint, and follows each like", async () => {
    config.FREE_DAILY_LIKE_LIMIT = 8;
    const viewer = await generateFakeUserWithDog();
    const target = await generateFakeUserWithDog();
    const caller = callerFor(viewer.user.id);

    await expect(caller.swipe.remainingLikes()).resolves.toEqual({
      likeLimit: 8,
      remainingLikes: 8,
    });

    await expect(
      caller.swipe.swipe({ id: target.dog.id, swipeType: "INTERESTED" }),
    ).resolves.toMatchObject({ likeLimit: 8, remainingLikes: 7 });
    await expect(caller.swipe.remainingLikes()).resolves.toEqual({
      likeLimit: 8,
      remainingLikes: 7,
    });
  });

  it("is null for a premium user", async () => {
    const viewer = await generateFakeUserWithDog(
      {},
      { plan: PlanType.PREMIUM },
    );

    await expect(
      callerFor(viewer.user.id).swipe.remainingLikes(),
    ).resolves.toMatchObject({ remainingLikes: null });
  });
});

describe("swipe.undo", () => {
  it("answers FORBIDDEN to a free user who calls it directly", async () => {
    const viewer = await generateFakeUserWithDog();
    const target = await generateFakeUserWithDog();
    const caller = callerFor(viewer.user.id);
    await caller.swipe.swipe({ id: target.dog.id, swipeType: "INTERESTED" });

    await expect(
      caller.swipe.undo({ id: target.dog.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      prisma.interest.count({ where: { requesterId: viewer.dog.id } }),
    ).resolves.toBe(1);
  });

  it("takes back a premium user's like and says what is left", async () => {
    const viewer = await generateFakeUserWithDog(
      {},
      { plan: PlanType.PREMIUM },
    );
    const target = await generateFakeUserWithDog();
    const caller = callerFor(viewer.user.id);
    await caller.swipe.swipe({ id: target.dog.id, swipeType: "INTERESTED" });

    await expect(caller.swipe.undo({ id: target.dog.id })).resolves.toEqual({
      likeLimit: expect.any(Number),
      remainingLikes: null,
      undone: true,
    });
    await expect(
      prisma.interest.count({ where: { requesterId: viewer.dog.id } }),
    ).resolves.toBe(0);
  });
});
