import prisma from "@pegada/database";
import { Language } from "@pegada/shared/i18n/types/types";

import { appRouter } from "../root";
import { createInnerTRPCContext } from "../trpc";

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

const callerFor = (userId: string) =>
  appRouter.createCaller(
    createInnerTRPCContext({ session: { user: { id: userId } } }),
  );

beforeEach(async () => {
  await prisma.message.deleteMany();
  await prisma.match.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.image.deleteMany();
  await prisma.dog.deleteMany();
  await prisma.subscriptionEvent.deleteMany();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("user.setLanguage", () => {
  it("stores a supported language for the signed-in user only", async () => {
    const [user, other] = await Promise.all([
      prisma.user.create({ data: { email: "language-a@pegada.app" } }),
      prisma.user.create({ data: { email: "language-b@pegada.app" } }),
    ]);

    await expect(
      callerFor(user.id).user.setLanguage({ language: Language.EnUs }),
    ).resolves.toEqual({ language: Language.EnUs, changed: true });

    const stored = await prisma.user.findMany({ orderBy: { email: "asc" } });
    expect(stored.map(({ language }) => language)).toEqual([
      Language.EnUs,
      null,
    ]);
    expect(other.language).toBeNull();
  });

  it("rejects a language the app has no copy for", async () => {
    const user = await prisma.user.create({
      data: { email: "language-c@pegada.app" },
    });

    await expect(
      callerFor(user.id).user.setLanguage({ language: "es-MX" as Language }),
    ).rejects.toThrow();

    const stored = await prisma.user.findUnique({ where: { id: user.id } });
    expect(stored?.language).toBeNull();
  });
});
