import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import { PlanType, SwipeType } from "@prisma/client";

import { LIKES_PREVIEW_LIMIT, LikesService } from "./likes-service";

jest.setTimeout(30_000);

type Fake = Awaited<ReturnType<typeof generateFakeUserWithDog>>;

beforeAll(async () => {
  await prisma.breed.createMany({ data: breedData, skipDuplicates: true });
});

beforeEach(async () => {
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

/** `from` swiped on `to`. `minutesAgo` keeps the order of likes deterministic. */
const swipe = (
  from: Fake,
  to: Fake,
  {
    type = SwipeType.INTERESTED as SwipeType,
    minutesAgo = 0,
    deletedAt = null as Date | null,
  } = {},
) =>
  prisma.interest.create({
    data: {
      requesterId: from.dog.id,
      responderId: to.dog.id,
      swipeType: type,
      deletedAt,
      lastPositiveAt:
        type === SwipeType.NOT_INTERESTED
          ? null
          : new Date(Date.now() - minutesAgo * 60_000),
    },
  });

const asViewer = (fake: Fake, plan: PlanType) => ({
  dogId: fake.dog.id,
  userId: fake.user.id,
  viewer: {
    plan,
    latitude: fake.user.latitude,
    longitude: fake.user.longitude,
  },
});

const setup = async (likers = 3) => {
  const me = await generateFakeUserWithDog();
  const others: Fake[] = [];
  for (let index = 0; index < likers; index += 1) {
    // eslint-disable-next-line no-await-in-loop
    const other = await generateFakeUserWithDog();
    // eslint-disable-next-line no-await-in-loop
    await swipe(other, me, { minutesAgo: index + 1 });
    others.push(other);
  }
  return { me, others };
};

describe("free accounts", () => {
  it("see at most six tiles but the whole count", async () => {
    const { me } = await setup(LIKES_PREVIEW_LIMIT + 3);

    const result = await LikesService.received(asViewer(me, PlanType.FREE));

    expect(result).toStrictEqual({
      locked: true,
      count: LIKES_PREVIEW_LIMIT + 3,
      previewCount: LIKES_PREVIEW_LIMIT,
    });
  });
});

describe("premium accounts", () => {
  it("get the dogs, newest like first", async () => {
    const { me, others } = await setup(3);

    const result = await LikesService.received(asViewer(me, PlanType.PREMIUM));

    expect(result.locked).toBe(false);
    if (result.locked) return;
    expect(result.count).toBe(3);
    expect(result.nextCursor).toBeNull();
    expect(result.items.map((dog) => dog.id)).toEqual(
      others.map(({ dog }) => dog.id),
    );
    expect(result.items[0]).toMatchObject({
      name: others[0]!.dog.name,
      images: [expect.objectContaining({ url: expect.any(String) })],
    });
  });

  it("count MAYBE like INTERESTED", async () => {
    const me = await generateFakeUserWithDog();
    const maybe = await generateFakeUserWithDog();
    await swipe(maybe, me, { type: SwipeType.MAYBE });

    const result = await LikesService.received(asViewer(me, PlanType.PREMIUM));

    expect(result).toMatchObject({ count: 1 });
    expect(result.locked || result.items[0]?.id).toBe(maybe.dog.id);
  });

  it("page without repeating or skipping a dog, and survive rows leaving", async () => {
    const { me, others } = await setup(5);
    const viewer = asViewer(me, PlanType.PREMIUM);

    const first = await LikesService.received({ ...viewer, limit: 2 });
    expect(first.locked).toBe(false);
    if (first.locked) return;
    expect(first.items.map((dog) => dog.id)).toEqual(
      others.slice(0, 2).map(({ dog }) => dog.id),
    );
    expect(first.nextCursor).toEqual(expect.any(String));

    // The user likes the last dog of the page back, which deletes that row from
    // the list the cursor points into. The next page must not break.
    await swipe(me, others[1]!);

    const second = await LikesService.received({
      ...viewer,
      limit: 2,
      cursor: first.nextCursor!,
    });
    expect(second.locked).toBe(false);
    if (second.locked) return;
    expect(second.items.map((dog) => dog.id)).toEqual(
      others.slice(2, 4).map(({ dog }) => dog.id),
    );
    // Count follows the list: five likes, one answered.
    expect(second.count).toBe(4);

    const third = await LikesService.received({
      ...viewer,
      limit: 2,
      cursor: second.nextCursor!,
    });
    expect(third.locked).toBe(false);
    if (third.locked) return;
    expect(third.items.map((dog) => dog.id)).toEqual([others[4]!.dog.id]);
    expect(third.nextCursor).toBeNull();
  });

  it("page through likes that share a lastPositiveAt without repeating or skipping one", async () => {
    const me = await generateFakeUserWithDog();
    const others = [
      await generateFakeUserWithDog(),
      await generateFakeUserWithDog(),
      await generateFakeUserWithDog(),
    ];
    // Two likes landing in the same millisecond, straddling the page boundary,
    // with an older one behind them. Only the id tiebreak orders the pair.
    const tied = new Date(Date.now() - 60_000);
    await prisma.interest.createMany({
      data: [
        { from: others[0]!, at: tied },
        { from: others[1]!, at: tied },
        { from: others[2]!, at: new Date(tied.getTime() - 60_000) },
      ].map(({ from, at }) => ({
        requesterId: from.dog.id,
        responderId: me.dog.id,
        swipeType: SwipeType.INTERESTED,
        lastPositiveAt: at,
      })),
    });
    const rows = await prisma.interest.findMany({
      where: { responderId: me.dog.id, lastPositiveAt: tied },
      orderBy: { id: "desc" },
    });
    const expectedOrder = [
      ...rows.map((row) => row.requesterId),
      others[2]!.dog.id,
    ];
    const viewer = asViewer(me, PlanType.PREMIUM);

    const first = await LikesService.received({ ...viewer, limit: 1 });
    expect(first.locked).toBe(false);
    if (first.locked) return;
    const second = await LikesService.received({
      ...viewer,
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.locked).toBe(false);
    if (second.locked) return;
    const third = await LikesService.received({
      ...viewer,
      limit: 1,
      cursor: second.nextCursor!,
    });
    expect(third.locked).toBe(false);
    if (third.locked) return;

    expect(
      [first, second, third].flatMap((page) => page.items.map((dog) => dog.id)),
    ).toEqual(expectedOrder);
    expect(third.nextCursor).toBeNull();
  });
});

describe.each([PlanType.FREE, PlanType.PREMIUM])("%s accounts", (plan) => {
  it("do not count a dog they already answered, like or pass", async () => {
    const { me, others } = await setup(3);
    await swipe(me, others[0]!); // liked back: a match, lives on Messages
    await swipe(me, others[1]!, { type: SwipeType.NOT_INTERESTED }); // passed

    const result = await LikesService.received(asViewer(me, plan));

    expect(result.count).toBe(1);
    expect(result.locked || result.items.map((dog) => dog.id)).toEqual(
      result.locked ? true : [others[2]!.dog.id],
    );
  });

  it("do not count dogs that took the like back", async () => {
    const { me, others } = await setup(2);
    await prisma.interest.updateMany({
      where: { requesterId: others[0]!.dog.id },
      data: { swipeType: SwipeType.NOT_INTERESTED },
    });
    await prisma.interest.updateMany({
      where: { requesterId: others[1]!.dog.id },
      data: { deletedAt: new Date() },
    });

    await expect(
      LikesService.received(asViewer(me, plan)),
    ).resolves.toMatchObject({ count: 0 });
  });

  it("do not count banned, deleted, shadowbanned or photoless dogs", async () => {
    const me = await generateFakeUserWithDog();
    const banned = await generateFakeUserWithDog({ banned: true });
    const removed = await generateFakeUserWithDog({ deletedAt: new Date() });
    const goneOwner = await generateFakeUserWithDog(
      {},
      { deletedAt: new Date() },
    );
    const shadowbanned = await generateFakeUserWithDog();
    await prisma.image.create({
      data: {
        dogId: shadowbanned.dog.id,
        position: 1,
        status: "REJECTED",
        url: "https://example.test/rejected.webp",
      },
    });
    const noPhoto = await generateFakeUserWithDog();
    await prisma.image.deleteMany({ where: { dogId: noPhoto.dog.id } });
    const visible = await generateFakeUserWithDog();

    for (const liker of [
      banned,
      removed,
      goneOwner,
      shadowbanned,
      noPhoto,
      visible,
    ]) {
      // eslint-disable-next-line no-await-in-loop
      await swipe(liker, me);
    }

    const result = await LikesService.received(asViewer(me, plan));

    expect(result.count).toBe(1);
    expect(result.locked || result.items.map((dog) => dog.id)).toEqual(
      result.locked ? true : [visible.dog.id],
    );
  });

  it("do not count a dog or an owner they reported", async () => {
    const me = await generateFakeUserWithDog();
    const reportedDog = await generateFakeUserWithDog();
    const reportedOwner = await generateFakeUserWithDog();
    const fine = await generateFakeUserWithDog();
    for (const liker of [reportedDog, reportedOwner, fine]) {
      // eslint-disable-next-line no-await-in-loop
      await swipe(liker, me);
    }
    await prisma.report.createMany({
      data: [
        {
          reporterId: me.user.id,
          targetType: "DOG",
          targetId: reportedDog.dog.id,
          reason: "OTHER",
        },
        {
          reporterId: me.user.id,
          targetType: "USER",
          targetId: reportedOwner.user.id,
          reason: "OTHER",
        },
        // Somebody else's report is no business of mine.
        {
          reporterId: fine.user.id,
          targetType: "DOG",
          targetId: fine.dog.id,
          reason: "OTHER",
        },
      ],
    });

    await expect(
      LikesService.received(asViewer(me, plan)),
    ).resolves.toMatchObject({ count: 1 });
  });

  it("only count likes sent to their own dog", async () => {
    const { me } = await setup(1);
    const stranger = await generateFakeUserWithDog();
    const bystander = await generateFakeUserWithDog();
    await swipe(bystander, stranger);

    await expect(
      LikesService.received(asViewer(me, plan)),
    ).resolves.toMatchObject({ count: 1 });
  });
});

describe("receivedForUser", () => {
  it("refuses a deleted account", async () => {
    const me = await generateFakeUserWithDog();
    await prisma.user.update({
      where: { id: me.user.id },
      data: { deletedAt: new Date() },
    });

    await expect(
      LikesService.receivedForUser({ userId: me.user.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("countForUser", () => {
  it("gives a free account only the count, by the same rules as the list", async () => {
    const { me, others } = await setup(3);
    await prisma.user.update({
      where: { id: me.user.id },
      data: { plan: PlanType.FREE },
    });
    await swipe(me, others[0]!, { type: SwipeType.NOT_INTERESTED });

    await expect(
      LikesService.countForUser({ userId: me.user.id }),
    ).resolves.toStrictEqual({ count: 2 });
  });
});
