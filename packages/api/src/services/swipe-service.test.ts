import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import {
  PremiumRequiredError,
  SwipeUndoNotAllowedError,
} from "@pegada/shared/errors/errors";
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

describe("undoSwipe", () => {
  const shippedLimit = config.FREE_DAILY_LIKE_LIMIT;

  const premium = () =>
    generateFakeUserWithDog({}, { plan: PlanType.PREMIUM });

  const undo = (requester: Person, responder: Person) =>
    new SwipeService({}).undoSwipe({
      responderId: responder.dog.id,
      userId: requester.user.id,
    });

  const interestOf = (requester: Person, responder: Person) =>
    prisma.interest.findUnique({
      where: {
        requesterId_responderId: {
          requesterId: requester.dog.id,
          responderId: responder.dog.id,
        },
      },
    });

  beforeEach(() => {
    config.FREE_DAILY_LIKE_LIMIT = 5;
  });

  afterEach(() => {
    config.FREE_DAILY_LIKE_LIMIT = shippedLimit;
  });

  it("removes the interest a like created, so the other dog no longer sees it", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target);

    await expect(undo(requester, target)).resolves.toMatchObject({
      undone: true,
    });

    await expect(interestOf(requester, target)).resolves.toBeNull();
    // What the target's Likes You is built from.
    await expect(
      prisma.interest.count({ where: { responderId: target.dog.id } }),
    ).resolves.toBe(0);
  });

  it("lets the same dog be liked again afterwards", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target);
    await undo(requester, target);

    await expect(swipe(requester, target)).resolves.toMatchObject({
      interest: expect.objectContaining({ swipeType: "INTERESTED" }),
    });
  });

  it("refunds the like against the daily limit", async () => {
    const requester = await generateFakeUserWithDog();
    const [a, b] = await Promise.all([
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, a);
    await swipe(requester, b);
    const service = new SwipeService({});

    await expect(
      service.getLikeQuota({ userId: requester.user.id }),
    ).resolves.toMatchObject({ remainingLikes: 3 });

    // Premium is what allows the rewind; the quota is what is read afterwards.
    await prisma.user.update({
      where: { id: requester.user.id },
      data: { plan: PlanType.PREMIUM },
    });
    const result = await undo(requester, b);
    await prisma.user.update({
      where: { id: requester.user.id },
      data: { plan: PlanType.FREE },
    });

    expect(result.undone).toBe(true);
    await expect(
      service.getLikeQuota({ userId: requester.user.id }),
    ).resolves.toMatchObject({ remainingLikes: 4 });
  });

  it("puts a changed row back exactly, a pass turned into a like included", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target, "NOT_INTERESTED");
    const passed = await interestOf(requester, target);

    await swipe(requester, target, "INTERESTED");
    await expect(interestOf(requester, target)).resolves.toMatchObject({
      swipeType: "INTERESTED",
    });

    await undo(requester, target);

    await expect(interestOf(requester, target)).resolves.toMatchObject({
      id: passed?.id,
      swipeType: "NOT_INTERESTED",
      lastPositiveAt: null,
      deletedAt: null,
      previousState: null,
    });
  });

  it("keeps the original like's clock when a maybe replaced it", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target, "INTERESTED");
    const liked = await interestOf(requester, target);

    await swipe(requester, target, "MAYBE");
    await undo(requester, target);

    await expect(interestOf(requester, target)).resolves.toMatchObject({
      swipeType: "INTERESTED",
      lastPositiveAt: liked?.lastPositiveAt,
    });
  });

  it("takes back a pass, which brings the dog back to the deck", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target, "NOT_INTERESTED");

    await expect(undo(requester, target)).resolves.toMatchObject({
      undone: true,
    });

    await expect(interestOf(requester, target)).resolves.toBeNull();
  });

  it("refuses to undo a swipe that made a match", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await prisma.interest.create({
      data: {
        requesterId: target.dog.id,
        responderId: requester.dog.id,
        swipeType: "INTERESTED",
      },
    });
    const response = await swipe(requester, target);
    expect(response.match).toBeDefined();

    await expect(undo(requester, target)).rejects.toMatchObject({
      name: SwipeUndoNotAllowedError.name,
      reason: "match",
    });

    await expect(interestOf(requester, target)).resolves.not.toBeNull();
    await expect(
      prisma.match.count({ where: { deletedAt: null } }),
    ).resolves.toBe(1);
  });

  it("refuses to undo a pass that closed a match", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await prisma.interest.create({
      data: {
        requesterId: target.dog.id,
        responderId: requester.dog.id,
        swipeType: "INTERESTED",
      },
    });
    await swipe(requester, target);
    await swipe(requester, target, "NOT_INTERESTED");

    await expect(undo(requester, target)).rejects.toMatchObject({
      reason: "match",
    });
  });

  it("refuses a swipe older than ten minutes", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target);
    const eleven = new Date(Date.now() - 11 * 60 * 1000).toISOString();
    await prisma.$executeRaw`UPDATE "Interest" SET "previousState" = jsonb_set("previousState", '{swipedAt}', to_jsonb(${eleven}::text)) WHERE "requesterId" = ${requester.dog.id}`;

    await expect(undo(requester, target)).rejects.toMatchObject({
      reason: "expired",
    });
    await expect(interestOf(requester, target)).resolves.not.toBeNull();
  });

  it("only takes back the latest swipe", async () => {
    const [requester, first, second] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, first);
    await swipe(requester, second);

    await expect(undo(requester, first)).rejects.toMatchObject({
      reason: "not_latest",
    });
    await expect(interestOf(requester, first)).resolves.not.toBeNull();

    await expect(undo(requester, second)).resolves.toMatchObject({
      undone: true,
    });
  });

  it("does not mistake an unrelated touch on an older row for a newer swipe", async () => {
    const [requester, first, second] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, first);
    await swipe(requester, second);
    // Something other than a swipe moves the older row's `updatedAt` ahead of
    // the newer one, the way a dog deletion cascade does.
    await prisma.$executeRaw`UPDATE "Interest" SET "updatedAt" = NOW() + interval '1 minute' WHERE "requesterId" = ${requester.dog.id} AND "responderId" = ${first.dog.id}`;

    await expect(undo(requester, second)).resolves.toMatchObject({
      undone: true,
    });
  });

  it("clears the rewind state when the dog it points at is deleted", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target);

    await DogService.deleteDog(target.dog.id);

    const interest = await interestOf(requester, target);
    expect(interest?.previousState).toBeNull();
    await expect(undo(requester, target)).resolves.toMatchObject({
      undone: false,
    });
  });

  describe("the like push", () => {
    const withPush = () =>
      generateFakeUserWithDog({}, { pushToken: "ExponentPushToken[test]" });

    it("goes out once across a like, an undo and a like again", async () => {
      const [requester, target] = await Promise.all([premium(), withPush()]);

      await swipe(requester, target);
      expect(enqueuePushNotification).toHaveBeenCalledTimes(1);

      await undo(requester, target);
      await swipe(requester, target);

      expect(enqueuePushNotification).toHaveBeenCalledTimes(1);
    });

    it("goes out again once the day is up", async () => {
      const [requester, target] = await Promise.all([premium(), withPush()]);

      await swipe(requester, target);
      await undo(requester, target);
      await prisma.$executeRaw`UPDATE "LikePush" SET "sentAt" = NOW() - interval '25 hours' WHERE "requesterId" = ${requester.dog.id}`;
      await swipe(requester, target);

      expect(enqueuePushNotification).toHaveBeenCalledTimes(2);
    });

    it("does not go out for a maybe that upgrades to a like", async () => {
      const [requester, target] = await Promise.all([premium(), withPush()]);

      await swipe(requester, target, "MAYBE");
      await swipe(requester, target, "INTERESTED");

      expect(enqueuePushNotification).toHaveBeenCalledTimes(1);
    });
  });

  it("is a no-op the second time, so a double tap cannot undo twice", async () => {
    const [requester, target, earlier] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, earlier);
    await swipe(requester, target);

    await expect(undo(requester, target)).resolves.toMatchObject({
      undone: true,
    });
    await expect(undo(requester, target)).resolves.toMatchObject({
      undone: false,
    });

    // The swipe before it was never the one being asked for.
    await expect(interestOf(requester, earlier)).resolves.not.toBeNull();
  });

  it("leaves a restored row alone when the undo is repeated", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target, "NOT_INTERESTED");
    await swipe(requester, target, "INTERESTED");
    await undo(requester, target);
    const restored = await interestOf(requester, target);

    await expect(undo(requester, target)).resolves.toMatchObject({
      undone: false,
    });

    await expect(interestOf(requester, target)).resolves.toStrictEqual(
      restored,
    );
  });

  it("undoes once when two taps arrive together", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target);

    const results = await Promise.all([
      undo(requester, target),
      undo(requester, target),
    ]);

    expect(results.map(({ undone }) => undone).sort()).toStrictEqual([
      false,
      true,
    ]);
    await expect(interestOf(requester, target)).resolves.toBeNull();
  });

  it("answers nothing to undo for a dog never swiped", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);

    await expect(undo(requester, target)).resolves.toMatchObject({
      undone: false,
    });
  });

  it("is a Premium feature", async () => {
    const [requester, target] = await Promise.all([
      generateFakeUserWithDog(),
      generateFakeUserWithDog(),
    ]);
    await swipe(requester, target);

    await expect(undo(requester, target)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: PremiumRequiredError.message,
    });
    await expect(interestOf(requester, target)).resolves.not.toBeNull();
  });

  it("never sends the rewind bookkeeping to the app", async () => {
    const [requester, target] = await Promise.all([
      premium(),
      generateFakeUserWithDog(),
    ]);

    const response = await swipe(requester, target);

    expect(response.interest).not.toHaveProperty("previousState");
  });
});
