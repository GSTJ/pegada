import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";

import MessageService from "./message-service";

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

afterAll(async () => {
  await prisma.$disconnect();
});

beforeAll(async () => {
  await prisma.breed.deleteMany();
  await prisma.breed.createMany({ data: breedData });
});

beforeEach(async () => {
  await prisma.message.deleteMany();
  await prisma.match.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.image.deleteMany();
  await prisma.dog.deleteMany();
  await prisma.user.deleteMany();
});

/** Two matched dogs and a message the first one sent to the second. */
const seedConversation = async () => {
  const [{ dog: sender }, { dog: receiver }] = await Promise.all([
    generateFakeUserWithDog(),
    generateFakeUserWithDog(),
  ]);

  const match = await prisma.match.create({
    data: { requesterId: sender.id, responderId: receiver.id },
  });

  const message = await prisma.message.create({
    data: {
      content: "woof",
      senderId: sender.id,
      receiverId: receiver.id,
      matchId: match.id,
    },
  });

  return { sender, receiver, match, message };
};

describe("MessageService.getMessages", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute));

  /** Five messages a minute apart, the third one deleted. */
  const seedThread = async () => {
    const { sender, receiver, match } = await seedConversation();
    await prisma.message.deleteMany();
    await prisma.message.createMany({
      data: [1, 2, 3, 4, 5].map((minute) => ({
        id: `m${minute}`,
        content: `message ${minute}`,
        createdAt: at(minute),
        deletedAt: minute === 3 ? at(10) : null,
        senderId: minute % 2 ? sender.id : receiver.id,
        receiverId: minute % 2 ? receiver.id : sender.id,
        matchId: match.id,
      })),
    });

    return { sender, receiver, match };
  };

  const idsOf = (messages: { id: string }[]) => messages.map(({ id }) => id);

  it("returns every column Message has, newest first", async () => {
    const { sender, match } = await seedThread();

    const messages = await MessageService.getMessages({
      matchId: match.id,
      dogId: sender.id,
    });

    // Against Prisma's own read, so a column added to the model and forgotten
    // in the raw select fails here.
    expect(messages).toStrictEqual(
      await prisma.message.findMany({
        where: { matchId: match.id, deletedAt: null },
        orderBy: { createdAt: "desc" },
      }),
    );
    expect(idsOf(messages)).toStrictEqual(["m5", "m4", "m2", "m1"]);
  });

  it("keeps lt, gt and limit exclusive and exact", async () => {
    const { receiver, match } = await seedThread();
    const read = (range: { lt?: Date; gt?: Date; limit?: number }) =>
      MessageService.getMessages({
        matchId: match.id,
        dogId: receiver.id,
        ...range,
      }).then(idsOf);

    await expect(read({ lt: at(4) })).resolves.toStrictEqual(["m2", "m1"]);
    await expect(read({ gt: at(2) })).resolves.toStrictEqual(["m5", "m4"]);
    await expect(read({ gt: at(1), lt: at(5) })).resolves.toStrictEqual([
      "m4",
      "m2",
    ]);
    await expect(read({ limit: 2 })).resolves.toStrictEqual(["m5", "m4"]);
    await expect(read({ gt: at(5) })).resolves.toStrictEqual([]);
  });

  it("shows nothing to a dog that is not in the match", async () => {
    const { match } = await seedThread();
    const { dog: stranger } = await generateFakeUserWithDog();

    await expect(
      MessageService.getMessages({ matchId: match.id, dogId: stranger.id }),
    ).resolves.toStrictEqual([]);
  });
});

describe("MessageService.deleteMessage", () => {
  it("soft-deletes a message its sender owns", async () => {
    const { sender, message } = await seedConversation();

    await MessageService.deleteMessage({
      messageId: message.id,
      senderId: sender.id,
    });

    const deleted = await prisma.message.findUnique({
      where: { id: message.id },
    });

    expect(deleted?.deletedAt).toBeInstanceOf(Date);
  });

  it("refuses to delete a message owned by another dog", async () => {
    const { receiver, message } = await seedConversation();

    await expect(
      MessageService.deleteMessage({
        messageId: message.id,
        senderId: receiver.id,
      }),
    ).rejects.toThrow("the sender is not the owner of the message");

    const untouched = await prisma.message.findUnique({
      where: { id: message.id },
    });

    expect(untouched?.deletedAt).toBeNull();
  });

  it("throws for an unknown message id", async () => {
    const { sender } = await seedConversation();

    await expect(
      MessageService.deleteMessage({
        messageId: "does-not-exist",
        senderId: sender.id,
      }),
    ).rejects.toThrow("Invalid messageId");
  });

  it("does not delete twice", async () => {
    const { sender, message } = await seedConversation();

    await MessageService.deleteMessage({
      messageId: message.id,
      senderId: sender.id,
    });

    await expect(
      MessageService.deleteMessage({
        messageId: message.id,
        senderId: sender.id,
      }),
    ).rejects.toThrow("Invalid messageId");
  });
});
