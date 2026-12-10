jest.mock<Record<string, unknown>>("@/services/payments", () => ({
  UserPlan: { Free: "FREE", Premium: "PREMIUM" },
}));

import { UserPlan } from "@/services/payments";

import { getPlanStatus } from "./plan-status";

const EXPIRES = "2026-12-09T12:00:00.000Z";

describe("getPlanStatus", () => {
  it("is free for a free plan, whatever else it carries", () => {
    expect(
      getPlanStatus({ userPlan: UserPlan.Free, expirationDate: EXPIRES }, "en"),
    ).toStrictEqual({ kind: "free" });
  });

  it("says renews while the subscription will renew", () => {
    expect(
      getPlanStatus(
        {
          userPlan: UserPlan.Premium,
          willRenew: true,
          periodType: "NORMAL",
          expirationDate: EXPIRES,
        },
        "en-US",
      ),
    ).toStrictEqual({ kind: "renews", date: "Dec 9, 2026" });
  });

  it("says ends once the user has cancelled", () => {
    expect(
      getPlanStatus(
        {
          userPlan: UserPlan.Premium,
          willRenew: false,
          periodType: "NORMAL",
          expirationDate: EXPIRES,
        },
        "en-US",
      ),
    ).toStrictEqual({ kind: "ends", date: "Dec 9, 2026" });
  });

  it.each([true, false])("says the trial ends (willRenew=%p)", (willRenew) => {
    expect(
      getPlanStatus(
        {
          userPlan: UserPlan.Premium,
          willRenew,
          periodType: "TRIAL",
          expirationDate: EXPIRES,
        },
        "en-US",
      ),
    ).toStrictEqual({ kind: "trialEnds", date: "Dec 9, 2026" });
  });

  it("writes the date in Portuguese for a pt-BR user", () => {
    const status = getPlanStatus(
      {
        userPlan: UserPlan.Premium,
        willRenew: true,
        expirationDate: EXPIRES,
      },
      "pt-BR",
    );

    expect(status).toStrictEqual({ kind: "renews", date: "9 dez 2026" });
  });

  it.each([undefined, null, "", "not a date"])(
    "shows no date for an unreadable expiration (%p)",
    (expirationDate) => {
      expect(
        getPlanStatus(
          { userPlan: UserPlan.Premium, willRenew: true, expirationDate },
          "en",
        ),
      ).toStrictEqual({ kind: "premium" });
    },
  );
});
