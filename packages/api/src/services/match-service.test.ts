import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import { ImageStatus } from "@prisma/client";

import MatchService from "./match-service";

jest.setTimeout(30_000);

// Postgres hands a connection's read counters over when that connection asks
// for it, so counting the rows a call read needs every query on the same one.
jest.mock("@pegada/database", () => {
  const { PrismaClient } =
    jest.requireActual<typeof import("@prisma/client")>("@prisma/client");
  // oxlint-disable-next-line no-restricted-properties -- no env module exposes it, Prisma reads it by itself
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.searchParams.set("connection_limit", "1");
  const client = new PrismaClient({ datasourceUrl: url.href });

  return { __esModule: true, default: client, prisma: client };
});

jest.mock("../shared/observability", () => ({
  observability: { capture: jest.fn(), captureError: jest.fn() },
  getPostHogNode: jest.fn(() => null),
}));

type Fake = Awaited<ReturnType<typeof generateFakeUserWithDog>>;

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

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

/** `from` matched with `to`. `messages` is how long ago each one was sent, and whether it was deleted. */
const matchDogs = async (
  from: Fake,
  to: Fake,
  {
    createdAt = minutesAgo(1000),
    messages = [] as { sent: number; deleted?: boolean }[],
  } = {},
) => {
  const match = await prisma.match.create({
    data: { requesterId: from.dog.id, responderId: to.dog.id, createdAt },
  });
  await prisma.message.createMany({
    data: messages.map(({ sent, deleted }) => ({
      content: `sent ${sent} minutes ago`,
      createdAt: minutesAgo(sent),
      deletedAt: deleted ? new Date() : null,
      senderId: from.dog.id,
      receiverId: to.dog.id,
      matchId: match.id,
    })),
  });

  return match;
};

const messageRowsRead = async () => {
  await prisma.$queryRaw`SELECT pg_stat_force_next_flush()::text`;
  const [row] = await prisma.$queryRaw<[{ rows: number }]>`
    SELECT (seq_tup_read + idx_tup_fetch)::int AS "rows"
    FROM pg_stat_user_tables
    WHERE relname = 'Message' AND schemaname = current_schema()
  `;

  return row.rows;
};

describe("MatchService.getMatchesForDog", () => {
  it("returns the other dog and the last message, whoever started the match", async () => {
    const me = await generateFakeUserWithDog();
    const first = await generateFakeUserWithDog();
    const second = await generateFakeUserWithDog();
    const sent = await matchDogs(me, first, {
      messages: [{ sent: 30 }, { sent: 10 }, { sent: 20 }],
    });
    const received = await matchDogs(second, me);

    const matches = await MatchService.getMatchesForDog(me.dog.id);

    expect(matches.map(({ id, dog }) => [id, dog.id])).toStrictEqual([
      [sent.id, first.dog.id],
      [received.id, second.dog.id],
    ]);
    expect(matches[0]?.dog.distance).toEqual(expect.any(Number));
    // The whole row, so a column added to Message cannot go missing here.
    expect(matches[0]?.lastMessage).toStrictEqual(
      await prisma.message.findFirst({
        where: { content: "sent 10 minutes ago" },
      }),
    );
    // The app tells a match nobody has written in yet by this being undefined.
    expect(matches[1]?.lastMessage).toBeUndefined();
  });

  it("orders by messages ever sent, never shows a deleted one, and breaks ties by newest match", async () => {
    const me = await generateFakeUserWithDog();
    const others: Fake[] = [];
    for (let index = 0; index < 4; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      others.push(await generateFakeUserWithDog());
    }
    const [a, b, c, d] = others as [Fake, Fake, Fake, Fake];

    const older = await matchDogs(me, a, { createdAt: minutesAgo(900) });
    const busiest = await matchDogs(me, b, {
      messages: [
        { sent: 1, deleted: true },
        { sent: 2, deleted: true },
        { sent: 3 },
      ],
    });
    const newer = await matchDogs(me, c, { createdAt: minutesAgo(800) });
    const allDeleted = await matchDogs(me, d, {
      messages: [
        { sent: 1, deleted: true },
        { sent: 2, deleted: true },
      ],
    });

    const matches = await MatchService.getMatchesForDog(me.dog.id);

    expect(
      matches.map(({ id, lastMessage }) => [id, lastMessage?.content]),
    ).toStrictEqual([
      [busiest.id, "sent 3 minutes ago"],
      [allDeleted.id, undefined],
      [newer.id, undefined],
      [older.id, undefined],
    ]);
  });

  it("hides deleted matches and dogs that are banned, deleted or shadowbanned", async () => {
    const me = await generateFakeUserWithDog();
    const visible = await generateFakeUserWithDog();
    const banned = await generateFakeUserWithDog({ banned: true });
    const deleted = await generateFakeUserWithDog({ deletedAt: new Date() });
    const rejected = await generateFakeUserWithDog();
    const pending = await generateFakeUserWithDog();
    const photoless = await generateFakeUserWithDog();
    const unmatched = await generateFakeUserWithDog();
    await prisma.image.create({
      data: {
        dogId: rejected.dog.id,
        url: "https://example.test/rejected.webp",
        position: 1,
        status: ImageStatus.REJECTED,
      },
    });
    await prisma.image.updateMany({
      where: { dogId: pending.dog.id },
      data: { status: ImageStatus.PENDING },
    });
    await prisma.image.deleteMany({ where: { dogId: photoless.dog.id } });

    const match = await matchDogs(me, visible);
    for (const other of [banned, deleted, rejected, pending, photoless]) {
      // eslint-disable-next-line no-await-in-loop
      await matchDogs(other, me, { messages: [{ sent: 1 }] });
    }
    const gone = await matchDogs(me, unmatched, { messages: [{ sent: 1 }] });
    await prisma.match.update({
      where: { id: gone.id },
      data: { deletedAt: new Date() },
    });

    const visibleIds = async () =>
      (await MatchService.getMatchesForDog(me.dog.id)).map(({ id }) => id);

    expect(await visibleIds()).toStrictEqual([match.id]);

    // The dog asking has to be visible too.
    await prisma.image.updateMany({
      where: { dogId: me.dog.id },
      data: { status: ImageStatus.REJECTED },
    });
    expect(await visibleIds()).toStrictEqual([]);
  });

  it("does not read messages from matches the dog is not in", async () => {
    const me = await generateFakeUserWithDog();
    const friend = await generateFakeUserWithDog();
    const stranger = await generateFakeUserWithDog();
    await matchDogs(me, friend, { messages: [{ sent: 1 }, { sent: 2 }] });
    await matchDogs(friend, stranger, {
      messages: Array.from({ length: 3000 }, (_, index) => ({ sent: index })),
    });
    await prisma.$executeRaw`ANALYZE "Message"`;

    const before = await messageRowsRead();
    const matches = await MatchService.getMatchesForDog(me.dog.id);
    const read = (await messageRowsRead()) - before;

    expect(matches).toHaveLength(1);
    // Two messages, each looked at once to count and once to find the last.
    expect(read).toBeLessThanOrEqual(4);
  });
});
