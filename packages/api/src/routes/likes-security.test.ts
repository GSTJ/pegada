import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import { DogProfileRequiredError } from "@pegada/shared/errors/errors";
import { PlanType, SwipeType } from "@prisma/client";

import { appRouter } from "../root";
import { PushNotificationService } from "../services/push-notification-service";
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
  await prisma.report.deleteMany();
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

const seedLikes = async (plan: PlanType, likers = 2) => {
  const me = await generateFakeUserWithDog({}, { plan });
  const others = await Promise.all(
    Array.from({ length: likers }, () => generateFakeUserWithDog()),
  );
  await prisma.interest.createMany({
    data: others.map(({ dog }, index) => ({
      requesterId: dog.id,
      responderId: me.dog.id,
      swipeType: SwipeType.INTERESTED,
      lastPositiveAt: new Date(Date.now() - index * 60_000),
    })),
  });

  return { me, others };
};

it("rejects an anonymous caller", async () => {
  const caller = appRouter.createCaller(
    createInnerTRPCContext({ session: null }),
  );

  await expect(caller.likes.received()).rejects.toMatchObject({
    code: "UNAUTHORIZED",
  });
});

it("gives a free user the count and nothing that identifies a dog", async () => {
  const { me, others } = await seedLikes(PlanType.FREE, 3);

  const response = await callerFor(me.user.id).likes.received();
  const wire = JSON.stringify(response);

  expect(response).toStrictEqual({
    locked: true,
    count: 3,
    previewCount: 3,
  });
  for (const { dog, user } of others) {
    expect(wire).not.toContain(dog.id);
    expect(wire).not.toContain(user.id);
    expect(wire).not.toContain(dog.name);
    expect(wire).not.toContain(user.email);
    for (const image of dog.images) expect(wire).not.toContain(image.url);
  }
});

it("gives a free user the badge count and only the count", async () => {
  const { me } = await seedLikes(PlanType.FREE, 3);

  await expect(callerFor(me.user.id).likes.count()).resolves.toStrictEqual({
    count: 3,
  });
});

it("stops counting at the max the app asks for, and only then", async () => {
  const { me } = await seedLikes(PlanType.FREE, 3);
  const { likes } = callerFor(me.user.id);

  await expect(likes.count({ max: 2 })).resolves.toStrictEqual({ count: 2 });
  // Builds that send nothing keep the exact number.
  await expect(likes.count()).resolves.toStrictEqual({ count: 3 });
  await expect(likes.count({ max: 0 })).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
});

it("rejects an anonymous caller on the count", async () => {
  const caller = appRouter.createCaller(
    createInnerTRPCContext({ session: null }),
  );

  await expect(caller.likes.count()).rejects.toMatchObject({
    code: "UNAUTHORIZED",
  });
});

it("cannot be talked into the full list by the request", async () => {
  const { me, others } = await seedLikes(PlanType.FREE, 3);
  const caller = callerFor(me.user.id);

  // Whatever the client sends, the plan on file decides the shape.
  const withCursor = await caller.likes.received({
    cursor: `${Date.now()}:${others[0]!.dog.id}`,
  });
  const smuggled = await caller.likes.received({
    plan: "PREMIUM",
    limit: 100,
  } as never);

  for (const response of [withCursor, smuggled]) {
    expect(response).toMatchObject({ locked: true, count: 3 });
    expect(response).not.toHaveProperty("items");
  }
});

it("gives a premium user the full list", async () => {
  const { me, others } = await seedLikes(PlanType.PREMIUM, 2);

  const response = await callerFor(me.user.id).likes.received();

  expect(response).toMatchObject({ locked: false, count: 2, nextCursor: null });
  expect(response.locked || response.items.map((dog) => dog.id)).toEqual(
    response.locked ? true : others.map(({ dog }) => dog.id),
  );
});

it("lets a premium user like back into a match and clears the row", async () => {
  const { me, others } = await seedLikes(PlanType.PREMIUM, 2);
  const caller = callerFor(me.user.id);
  const [target, remaining] = others as [
    (typeof others)[number],
    (typeof others)[number],
  ];

  const swiped = await caller.swipe.swipe({
    id: target.dog.id,
    swipeType: "INTERESTED",
  });

  expect(swiped).toHaveProperty("match.id");

  const after = await caller.likes.received();
  expect(after).toMatchObject({ locked: false, count: 1 });
  expect(after.locked || after.items.map((dog) => dog.id)).toEqual(
    after.locked ? true : [remaining.dog.id],
  );
});

it("clears the row when a premium user passes", async () => {
  const { me, others } = await seedLikes(PlanType.PREMIUM, 2);
  const caller = callerFor(me.user.id);

  await caller.swipe.swipe({
    id: others[0]!.dog.id,
    swipeType: "NOT_INTERESTED",
  });

  await expect(caller.likes.received()).resolves.toMatchObject({
    locked: false,
    count: 1,
  });
});

it("rejects a malformed cursor", async () => {
  const { me } = await seedLikes(PlanType.PREMIUM, 1);

  for (const cursor of ["not a cursor", "1:abc:many", "1:abc:3:4"]) {
    // eslint-disable-next-line no-await-in-loop
    await expect(
      callerFor(me.user.id).likes.received({ cursor }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
});

it("asks a user without a dog to make a profile", async () => {
  const user = await prisma.user.create({ data: { email: "nodog@test.dev" } });

  await expect(callerFor(user.id).likes.received()).rejects.toMatchObject({
    code: "PRECONDITION_FAILED",
    message: DogProfileRequiredError.message,
  });
});
