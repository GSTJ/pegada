import { PlanType } from "@prisma/client";

import {
  getEffectivePlan,
  LIFETIME_PREMIUM_UNTIL,
  PREMIUM_GRACE_MS,
} from "./effective-plan";
import PaymentService from "./payment-service";

jest.mock("../shared/analytics", () => ({ captureEvent: jest.fn() }));
jest.mock("../errors/errors", () => ({
  sendError: jest.fn(),
  logDebug: () => undefined,
  errorDebug: () => undefined,
}));

const NOW = new Date("2026-06-10T12:00:00Z");
const ago = (milliseconds: number) => new Date(NOW.getTime() - milliseconds);
const DAY = 24 * 60 * 60 * 1000;

describe("getEffectivePlan", () => {
  it("keeps a paid user whose date is still ahead", () => {
    const user = { plan: PlanType.PREMIUM, premiumUntil: ago(-DAY) };

    expect(getEffectivePlan(user, NOW)).toBe(PlanType.PREMIUM);
  });

  it("keeps a user inside the three day grace buffer", () => {
    const user = { plan: PlanType.PREMIUM, premiumUntil: ago(2 * DAY) };

    expect(getEffectivePlan(user, NOW)).toBe(PlanType.PREMIUM);
  });

  it("keeps a user exactly on the edge of the buffer", () => {
    const user = {
      plan: PlanType.PREMIUM,
      premiumUntil: ago(PREMIUM_GRACE_MS),
    };

    expect(getEffectivePlan(user, NOW)).toBe(PlanType.PREMIUM);
  });

  it("reads PREMIUM as FREE once the date is more than three days gone", () => {
    const user = { plan: PlanType.PREMIUM, premiumUntil: ago(5 * DAY) };

    expect(getEffectivePlan(user, NOW)).toBe(PlanType.FREE);
  });

  it("trusts a PREMIUM row with no date, as legacy rows have none", () => {
    const user = { plan: PlanType.PREMIUM, premiumUntil: null };

    expect(getEffectivePlan(user, NOW)).toBe(PlanType.PREMIUM);
  });

  it("keeps a lifetime grant premium, whatever the clock says", () => {
    const user = {
      plan: PlanType.PREMIUM,
      premiumUntil: LIFETIME_PREMIUM_UNTIL,
    };

    expect(getEffectivePlan(user, NOW)).toBe(PlanType.PREMIUM);
    expect(getEffectivePlan(user, new Date("9999-12-31T23:59:59.999Z"))).toBe(
      PlanType.PREMIUM,
    );
  });

  it("never upgrades a FREE row, whatever its date says", () => {
    const user = { plan: PlanType.FREE, premiumUntil: ago(-30 * DAY) };

    expect(getEffectivePlan(user, NOW)).toBe(PlanType.FREE);
  });

  it("is what PaymentService exposes", () => {
    expect(PaymentService.getEffectivePlan).toBe(getEffectivePlan);
  });
});
