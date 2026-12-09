import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import { PlanType } from "@prisma/client";

import { config } from "../shared/config";
import { DogService } from "./dog-service";
import { PushNotificationService } from "./push-notification-service";
import { SwipeService } from "./swipe-service";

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

jest.setTimeout(30_000);

const enqueuePushNotification = jest.mocked(
  PushNotificationService.enqueuePushNotification,
);

type Person = Awaited<ReturnType<typeof generateFakeUserWithDog>>;

/** Swipes the way the route does: with the requester's full dog row. */
const swipe = async (
  requester: Person,
  responder: Person,
  swipeType: "INTERESTED" | "MAYBE" | "NOT_INTERESTED" = "INTERESTED",
) => {
  const dog = await DogService.getFullDogByUserId(requester.user.id);
  if (!dog) throw new Error("fixture dog is missing");

  return new SwipeService({}).swipeDog({
    requester: dog,
    responderId: responder.dog.id,
    swipeType,
    userId: requester.user.id,
  });
};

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

describe("likes left", () => {
  const shippedLimit = config.FREE_DAILY_LIKE_LIMIT;

  beforeEach(() => {
    config.FREE_DAILY_LIKE_LIMIT = 5;
  });

  afterEach(() => {
    config.FREE_DAILY_LIKE_LIMIT = shippedLimit;
  });

  it("counts down on every new like and maybe", async () => {
    const requester = await generateFakeUserWithDog();
    const [a, b, c] = await Promise.all([
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);

    await expect(swipe(requester, a)).resolves.toMatchObject({
      likeLimit: 5,
      remainingLikes: 4,
    });
    await expect(swipe(requester, b, "MAYBE")).resolves.toMatchObject({
      likeLimit: 5,
      remainingLikes: 3,
    });
    await expect(swipe(requester, c)).resolves.toMatchObject({
      remainingLikes: 2,
    });
  });

  it("does not count a repeat like on the same dog inside 24 hours", async () => {
    const requester = await generateFakeUserWithDog();
    const target = await generateFakeUserWithDog();

    await swipe(requester, target, "MAYBE");

    await expect(swipe(requester, target, "INTERESTED")).resolves.toMatchObject(
      { remainingLikes: 4 },
    );
  });

  it("leaves a pass out of the response and out of the count", async () => {
    const requester = await generateFakeUserWithDog();
    const target = await generateFakeUserWithDog();

    const passed = await swipe(requester, target, "NOT_INTERESTED");

    expect(passed).not.toHaveProperty("remainingLikes");
    expect(passed).not.toHaveProperty("likeLimit");
    await expect(
      new SwipeService({}).getLikeQuota({ userId: requester.user.id }),
    ).resolves.toEqual({ likeLimit: 5, remainingLikes: 5 });
  });

  it("reports zero on the like that uses the last of the allowance", async () => {
    const requester = await generateFakeUserWithDog();
    const targets = await Promise.all(
      Array.from({ length: 5 }, () => generateFakeUserWithDog()),
    );

    let last: Awaited<ReturnType<typeof swipe>> | undefined;
    for (const target of targets) {
      // Sequential on purpose: the point is the count, not concurrency.
      // oxlint-disable-next-line no-await-in-loop
      last = await swipe(requester, target);
    }

    expect(last).toMatchObject({ remainingLikes: 0 });
    await expect(
      new SwipeService({}).getLikeQuota({ userId: requester.user.id }),
    ).resolves.toEqual({ likeLimit: 5, remainingLikes: 0 });
  });

  it("is null for a premium user, who has no allowance", async () => {
    const requester = await generateFakeUserWithDog(
      {},
      { plan: PlanType.PREMIUM },
    );
    const target = await generateFakeUserWithDog();

    await expect(swipe(requester, target)).resolves.toMatchObject({
      likeLimit: 5,
      remainingLikes: null,
    });
    await expect(
      new SwipeService({}).getLikeQuota({ userId: requester.user.id }),
    ).resolves.toEqual({ likeLimit: 5, remainingLikes: null });
  });
});
