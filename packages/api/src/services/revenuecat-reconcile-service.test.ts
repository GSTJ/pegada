import prisma from "@pegada/database";
import { PlanType } from "@prisma/client";

import { sendError } from "../errors/errors";
import { config } from "../shared/config";
import PaymentService from "./payment-service";
import {
  RECONCILE_BATCH_LIMIT,
  RevenueCatReconcileService,
} from "./revenuecat-reconcile-service";

jest.mock("../errors/errors", () => ({
  sendError: jest.fn(),
  logDebug: () => undefined,
  errorDebug: () => undefined,
}));

jest.mock("../shared/analytics", () => ({ captureEvent: jest.fn() }));

const NOW = new Date("2026-06-10T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const around = (days: number) => new Date(NOW.getTime() + days * DAY);

const seed = (
  email: string,
  data: { plan?: PlanType; premiumUntil?: Date | null; deletedAt?: Date } = {},
) =>
  prisma.user.create({
    data: { email, plan: data.plan ?? PlanType.PREMIUM, ...data },
  });

describe("RevenueCatReconcileService", () => {
  const originalKey = config.REVENUECAT_SECRET_API_KEY;
  let sync: jest.SpyInstance;

  beforeEach(async () => {
    // Dependents first. Other suites leave dogs behind, and a user with a dog
    // cannot be deleted, so which suite ran before this one decided whether it
    // passed.
    await prisma.report.deleteMany();
    await prisma.message.deleteMany();
    await prisma.match.deleteMany();
    await prisma.interest.deleteMany();
    await prisma.image.deleteMany();
    await prisma.dog.deleteMany();
    await prisma.user.deleteMany();
    config.REVENUECAT_SECRET_API_KEY = "sk_test";
    sync = jest
      .spyOn(PaymentService.prototype, "syncFromRevenueCat")
      .mockResolvedValue({
        plan: PlanType.PREMIUM,
        premiumUntil: null,
        source: "revenuecat",
      });
  });

  afterEach(() => {
    config.REVENUECAT_SECRET_API_KEY = originalKey;
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("does nothing without the RevenueCat key", async () => {
    config.REVENUECAT_SECRET_API_KEY = undefined;
    await seed("no-key@pegada.app", { premiumUntil: around(-1) });

    await expect(RevenueCatReconcileService.run(NOW)).resolves.toStrictEqual({
      configured: false,
      candidates: 0,
      synced: 0,
      failed: 0,
    });
    expect(sync).not.toHaveBeenCalled();
  });

  it("syncs PREMIUM users within three days either side of their paid-through date", async () => {
    const [recentlyLapsed, dueSoon] = await Promise.all([
      seed("lapsed-2d@pegada.app", { premiumUntil: around(-2) }),
      seed("due-in-2d@pegada.app", { premiumUntil: around(2) }),
      // Out of the window, free, legacy (no date) and deleted: all left alone.
      seed("lapsed-10d@pegada.app", { premiumUntil: around(-10) }),
      seed("due-in-10d@pegada.app", { premiumUntil: around(10) }),
      seed("free@pegada.app", { plan: PlanType.FREE, premiumUntil: around(1) }),
      seed("legacy@pegada.app", { premiumUntil: null }),
      seed("deleted@pegada.app", {
        premiumUntil: around(1),
        deletedAt: NOW,
      }),
    ]);

    const summary = await RevenueCatReconcileService.run(NOW);

    expect(summary).toStrictEqual({
      configured: true,
      candidates: 2,
      synced: 2,
      failed: 0,
    });
    expect(sync.mock.calls.map(([id]) => id).sort()).toStrictEqual(
      [recentlyLapsed.id, dueSoon.id].sort(),
    );
  });

  it("counts a failed sync, reports it, and carries on with the rest", async () => {
    const [bad, good] = await Promise.all([
      seed("bad@pegada.app", { premiumUntil: around(-1) }),
      seed("good@pegada.app", { premiumUntil: around(1) }),
    ]);
    sync.mockImplementation((id: string) =>
      id === bad.id
        ? Promise.reject(new Error("RevenueCat answered 503"))
        : Promise.resolve({
            plan: PlanType.PREMIUM,
            premiumUntil: null,
            source: "revenuecat",
          }),
    );

    await expect(RevenueCatReconcileService.run(NOW)).resolves.toStrictEqual({
      configured: true,
      candidates: 2,
      synced: 1,
      failed: 1,
    });
    expect(sync).toHaveBeenCalledWith(good.id);
    expect(sendError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        scope: "revenuecat-reconcile",
        userId: bad.id,
      }),
    );
  });

  it("caps one run at the batch limit", async () => {
    const count = RECONCILE_BATCH_LIMIT + 5;
    await prisma.user.createMany({
      data: Array.from({ length: count }, (_, index) => ({
        email: `cap-${index}@pegada.app`,
        plan: PlanType.PREMIUM,
        premiumUntil: around(1),
      })),
    });

    const summary = await RevenueCatReconcileService.run(NOW);

    expect(summary.candidates).toBe(RECONCILE_BATCH_LIMIT);
    expect(sync).toHaveBeenCalledTimes(RECONCILE_BATCH_LIMIT);
  });
});
