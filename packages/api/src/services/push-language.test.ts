import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import { Language } from "@pegada/shared/i18n/types/types";

import MatchService from "./match-service";
import MessageService from "./message-service";
import { PushNotificationService } from "./push-notification-service";
import { selectUnansweredMatchCandidates } from "./reengagement-candidates";
import { SwipeService } from "./swipe-service";
import { TranslationService } from "./translation-service";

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

const PUSH_TOKEN = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]";

type CopyKey =
  | "server:notification.match.title"
  | "server:notification.match.body"
  | "server:notification.message.title"
  | "server:notification.like.title"
  | "server:notification.like.body"
  | "server:notification.reengagement.unansweredMatch.title"
  | "server:notification.reengagement.unansweredMatch.body";

/** The same strings the push would carry, so the test names no copy twice. */
const t = (
  key: CopyKey,
  lng: Language,
  replace?: Record<string, unknown>,
): string => TranslationService.translate(key, { lng, replace });

const seedPair = async ({
  senderUser = {},
  recipientUser = {},
}: {
  senderUser?: Record<string, unknown>;
  recipientUser?: Record<string, unknown>;
}) => {
  const [sender, recipient] = await Promise.all([
    generateFakeUserWithDog(undefined, { country: "Brazil", ...senderUser }),
    generateFakeUserWithDog(undefined, {
      pushToken: PUSH_TOKEN,
      ...recipientUser,
    }),
  ]);

  return { sender, recipient };
};

jest.setTimeout(30_000);

beforeAll(async () => {
  await prisma.breed.createMany({ data: breedData, skipDuplicates: true });
});

beforeEach(async () => {
  enqueuePushNotification.mockClear();
  await prisma.notificationLog.deleteMany();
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

describe("match push", () => {
  it("is English for an en-US recipient even when a pt-BR user made the match", async () => {
    const { sender, recipient } = await seedPair({
      recipientUser: { language: Language.EnUs, country: "United States" },
    });

    const service = new MatchService({ language: Language.PtBr });
    const { notification } = await service.createMatch(
      sender.dog.id,
      recipient.dog.id,
      prisma,
    );

    expect(notification?.title).toBe(
      t("server:notification.match.title", Language.EnUs, {
        name: recipient.dog.name,
      }),
    );
    expect(notification?.body).toBe(
      t("server:notification.match.body", Language.EnUs),
    );
    expect(notification?.title).not.toBe(
      t("server:notification.match.title", Language.PtBr, {
        name: recipient.dog.name,
      }),
    );
  });

  it("stays pt-BR for a pt-BR recipient even when an en-US user made the match", async () => {
    const { sender, recipient } = await seedPair({
      recipientUser: { language: Language.PtBr },
    });

    const service = new MatchService({ language: Language.EnUs });
    const { notification } = await service.createMatch(
      sender.dog.id,
      recipient.dog.id,
      prisma,
    );

    expect(notification?.body).toBe(
      t("server:notification.match.body", Language.PtBr),
    );
  });

  it("falls back to the sender's language when the recipient has none on file", async () => {
    const { sender, recipient } = await seedPair({
      recipientUser: { language: null, country: null },
    });

    const service = new MatchService({ language: Language.PtBr });
    const { notification } = await service.createMatch(
      sender.dog.id,
      recipient.dog.id,
      prisma,
    );

    expect(notification?.body).toBe(
      t("server:notification.match.body", Language.PtBr),
    );
  });
});

describe("message push", () => {
  it("is written in the receiver's language, not the sender's", async () => {
    const { sender, recipient } = await seedPair({
      recipientUser: { language: Language.EnUs },
    });
    const match = await prisma.match.create({
      data: { requesterId: sender.dog.id, responderId: recipient.dog.id },
    });

    await new MessageService({ language: Language.PtBr }).sendMessage(
      "woof",
      sender.dog.id,
      match.id,
    );

    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        to: PUSH_TOKEN,
        body: "woof",
        title: t("server:notification.message.title", Language.EnUs, {
          name: sender.dog.name,
        }),
        pushKind: "message",
      }),
    );
  });
});

describe("like push", () => {
  it("is written in the liked dog owner's language, not the swiper's", async () => {
    const { recipient } = await seedPair({
      recipientUser: { language: Language.EnUs },
    });

    await new SwipeService({ language: Language.PtBr }).sendLikeNotification(
      recipient.dog.id,
    );

    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: t("server:notification.like.title", Language.EnUs, {
          name: recipient.dog.name,
        }),
        body: t("server:notification.like.body", Language.EnUs),
        pushKind: "like",
      }),
    );
  });

  it("falls back to the swiper's language for a recipient with none on file", async () => {
    const { recipient } = await seedPair({
      recipientUser: { language: null, country: null },
    });

    await new SwipeService({ language: Language.PtBr }).sendLikeNotification(
      recipient.dog.id,
    );

    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        body: t("server:notification.like.body", Language.PtBr),
      }),
    );
  });
});

describe("re-engagement push", () => {
  const NOW = new Date("2026-09-01T21:00:00.000Z");
  const hoursAgo = (hours: number) =>
    new Date(NOW.getTime() - hours * 60 * 60 * 1000);

  it("is written per user: English for en-US, pt-BR for pt-BR and for unknown users", async () => {
    const [english, portuguese, unknown] = await Promise.all([
      generateFakeUserWithDog(undefined, {
        pushToken: PUSH_TOKEN,
        language: Language.EnUs,
        country: "United States",
      }),
      generateFakeUserWithDog(undefined, {
        pushToken: PUSH_TOKEN,
        language: Language.PtBr,
      }),
      generateFakeUserWithDog(undefined, {
        pushToken: PUSH_TOKEN,
        language: null,
        country: null,
      }),
    ]);

    // One silent match per user, each against the same partner dog.
    const partner = await generateFakeUserWithDog();
    const matches = await Promise.all(
      [english, portuguese, unknown].map(({ dog }) =>
        prisma.match.create({
          data: {
            requesterId: dog.id,
            responderId: partner.dog.id,
            createdAt: hoursAgo(30),
          },
        }),
      ),
    );
    expect(matches).toHaveLength(3);

    const candidates = await selectUnansweredMatchCandidates(NOW);
    const byUser = new Map(
      candidates.map((candidate) => [candidate.userId, candidate]),
    );

    const bodyFor = (lng: Language, name: string) =>
      t("server:notification.reengagement.unansweredMatch.body", lng, { name });

    expect(byUser.get(english.user.id)?.body).toBe(
      bodyFor(Language.EnUs, partner.dog.name),
    );
    expect(byUser.get(portuguese.user.id)?.body).toBe(
      bodyFor(Language.PtBr, partner.dog.name),
    );
    expect(byUser.get(unknown.user.id)?.body).toBe(
      bodyFor(Language.PtBr, partner.dog.name),
    );
    expect(byUser.get(english.user.id)?.title).toBe(
      t(
        "server:notification.reengagement.unansweredMatch.title",
        Language.EnUs,
        {
          name: partner.dog.name,
        },
      ),
    );
  });
});
