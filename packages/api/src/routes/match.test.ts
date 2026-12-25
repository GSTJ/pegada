import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";

import { appRouter } from "../root";
import { fingerprintMatchList } from "../shared/match-list-fingerprint";
import { createInnerTRPCContext } from "../trpc";

jest.mock("../shared/observability", () => ({
  observability: { capture: jest.fn(), captureError: jest.fn() },
  getPostHogNode: jest.fn(() => null),
}));

jest.mock("superjson", () => ({
  __esModule: true,
  default: {
    serialize: (value: unknown) => value,
    deserialize: (value: unknown) => value,
  },
}));

const callerFor = (userId: string) =>
  appRouter.createCaller(
    createInnerTRPCContext({ session: { user: { id: userId } } }),
  );

/** One person with two matches, the first of which has a message. */
const createMatches = async () => {
  const me = await generateFakeUserWithDog();
  const friend = await generateFakeUserWithDog();
  const quiet = await generateFakeUserWithDog();

  const match = await prisma.match.create({
    data: { requesterId: me.dog.id, responderId: friend.dog.id },
  });
  const quietMatch = await prisma.match.create({
    data: { requesterId: quiet.dog.id, responderId: me.dog.id },
  });
  const message = await prisma.message.create({
    data: {
      content: "hello",
      matchId: match.id,
      senderId: friend.dog.id,
      receiverId: me.dog.id,
    },
  });

  return { me, friend, match, quietMatch, message };
};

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

describe("match.getAllIfChanged", () => {
  it("sends the same list as getAll, then only says it did not change", async () => {
    const { me } = await createMatches();
    const caller = callerFor(me.user.id);

    const list = await caller.match.getAll();
    const first = await caller.match.getAllIfChanged({});

    expect(list).toHaveLength(2);
    expect(first).toEqual({
      changed: true,
      fingerprint: expect.any(String),
      matches: list,
    });
    if (!first.changed) throw new Error("expected the full list");

    await expect(
      caller.match.getAllIfChanged({ fingerprint: first.fingerprint }),
    ).resolves.toEqual({ changed: false });
  });

  it.each<
    [string, (seed: Awaited<ReturnType<typeof createMatches>>) => unknown]
  >([
    [
      "a new message",
      ({ me, friend, match }) =>
        prisma.message.create({
          data: {
            content: "hi",
            matchId: match.id,
            senderId: me.dog.id,
            receiverId: friend.dog.id,
          },
        }),
    ],
    [
      "a deleted message",
      ({ message }) =>
        prisma.message.update({
          where: { id: message.id },
          data: { deletedAt: new Date() },
        }),
    ],
    [
      "an unmatch",
      ({ quietMatch }) =>
        prisma.match.update({
          where: { id: quietMatch.id },
          data: { deletedAt: new Date() },
        }),
    ],
    [
      "a banned dog",
      ({ friend }) =>
        prisma.dog.update({
          where: { id: friend.dog.id },
          data: { banned: true },
        }),
    ],
    [
      "a rejected photo",
      ({ friend }) =>
        prisma.image.updateMany({
          where: { dogId: friend.dog.id },
          data: { status: "REJECTED" },
        }),
    ],
    [
      "the other person moving",
      ({ friend }) =>
        prisma.user.update({
          where: { id: friend.user.id },
          data: { latitude: 40 },
        }),
    ],
  ])("sends the new list after %s", async (_change, apply) => {
    const seed = await createMatches();
    const caller = callerFor(seed.me.user.id);

    const first = await caller.match.getAllIfChanged({});
    if (!first.changed) throw new Error("expected the full list");

    await apply(seed);

    await expect(
      caller.match.getAllIfChanged({ fingerprint: first.fingerprint }),
    ).resolves.toEqual({
      changed: true,
      fingerprint: expect.not.stringMatching(first.fingerprint),
      matches: await caller.match.getAll(),
    });
  });
});

describe("fingerprintMatchList", () => {
  const quiet = { id: "a", lastMessage: undefined };
  const chatty = { id: "b", lastMessage: { createdAt: new Date(1) } };

  it("ignores the order the database returned ties in", () => {
    expect(fingerprintMatchList([quiet, chatty])).toBe(
      fingerprintMatchList([chatty, quiet]),
    );
  });

  it("notices a change that only moves a date", () => {
    const edited = { id: "b", lastMessage: { createdAt: new Date(2) } };

    expect(fingerprintMatchList([quiet, edited])).not.toBe(
      fingerprintMatchList([quiet, chatty]),
    );
  });
});
