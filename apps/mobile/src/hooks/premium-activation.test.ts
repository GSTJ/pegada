import type { ActivationDependencies } from "./premium-activation";

import {
  POLL_ATTEMPTS,
  POLL_INTERVAL_MS,
  runPremiumActivation,
} from "./premium-activation";

const free = { plan: "FREE", source: "db" } as const;
const premium = { plan: "PREMIUM", source: "revenuecat" } as const;

/** A virtual clock: `wait` advances it, so lag is exact and nothing sleeps. */
const build = (overrides: Partial<ActivationDependencies> = {}) => {
  let clock = 1_000;
  const waits: number[] = [];

  const dependencies = {
    sync: jest.fn().mockResolvedValue(premium),
    clearLikeLimit: jest.fn(),
    endLikeLimitLiveStatus: jest.fn().mockResolvedValue(undefined),
    refreshMyDog: jest.fn(),
    refreshAfterConfirmed: jest.fn(),
    reportError: jest.fn(),
    trackConfirmed: jest.fn(),
    wait: (milliseconds: number) => {
      waits.push(milliseconds);
      clock += milliseconds;
      return Promise.resolve();
    },
    now: () => clock,
    ...overrides,
  };

  return { dependencies, waits };
};

describe("runPremiumActivation", () => {
  it("confirms on the first answer without polling", async () => {
    const { dependencies, waits } = build();

    const result = await runPremiumActivation("purchase", dependencies);

    expect(result).toStrictEqual({
      confirmed: true,
      lagMs: 0,
      attempts: 1,
      source: "purchase",
    });
    expect(waits).toStrictEqual([]);
    expect(dependencies.refreshMyDog).toHaveBeenCalledTimes(1);
    expect(dependencies.refreshAfterConfirmed).toHaveBeenCalledTimes(1);
  });

  it("fires Premium Server Confirmed with the lag and the source, once", async () => {
    const sync = jest
      .fn()
      .mockResolvedValueOnce(free)
      .mockResolvedValueOnce(premium);
    const { dependencies } = build({ sync });

    await runPremiumActivation("restore", dependencies);

    expect(dependencies.trackConfirmed).toHaveBeenCalledTimes(1);
    expect(dependencies.trackConfirmed).toHaveBeenCalledWith({
      lag_ms: POLL_INTERVAL_MS,
      source: "restore",
    });
  });

  it("does not fire Premium Server Confirmed when the server never agrees", async () => {
    const { dependencies } = build({
      sync: jest.fn().mockResolvedValue(free),
    });

    await runPremiumActivation("purchase", dependencies);

    expect(dependencies.trackConfirmed).not.toHaveBeenCalled();
  });

  it("never throws when tracking does", async () => {
    const failure = new Error("analytics down");
    const { dependencies } = build({
      trackConfirmed: jest.fn(() => {
        throw failure;
      }),
    });

    await expect(
      runPremiumActivation("purchase", dependencies),
    ).resolves.toMatchObject({ confirmed: true });
    expect(dependencies.reportError).toHaveBeenCalledWith(failure, {
      scope: "premium-activation.track",
    });
  });

  it("clears the like limit and the live status before asking the server", async () => {
    const order: string[] = [];
    const { dependencies } = build({
      clearLikeLimit: jest.fn(() => order.push("clearLikeLimit")),
      endLikeLimitLiveStatus: jest.fn(() => {
        order.push("endLiveStatus");
        return Promise.resolve();
      }),
      sync: jest.fn(() => {
        order.push("sync");
        return Promise.resolve(premium);
      }),
    });

    await runPremiumActivation("restore", dependencies);

    expect(order).toStrictEqual(["clearLikeLimit", "endLiveStatus", "sync"]);
  });

  it("polls every two seconds until the server says PREMIUM", async () => {
    const sync = jest
      .fn()
      .mockResolvedValueOnce(free)
      .mockResolvedValueOnce(free)
      .mockResolvedValueOnce(premium);
    const { dependencies, waits } = build({ sync });

    const result = await runPremiumActivation("purchase", dependencies);

    expect(result).toMatchObject({
      confirmed: true,
      attempts: 3,
      lagMs: 2 * POLL_INTERVAL_MS,
    });
    expect(waits).toStrictEqual([POLL_INTERVAL_MS, POLL_INTERVAL_MS]);
  });

  it("keeps polling when the server is not configured and only reads its own row", async () => {
    const sync = jest
      .fn()
      .mockResolvedValueOnce(free)
      .mockResolvedValueOnce({ plan: "PREMIUM", source: "db" });
    const { dependencies } = build({ sync });

    const result = await runPremiumActivation("purchase", dependencies);

    expect(result.confirmed).toBe(true);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it("gives up after the first call plus five polls", async () => {
    const { dependencies, waits } = build({
      sync: jest.fn().mockResolvedValue(free),
    });

    const result = await runPremiumActivation("purchase", dependencies);

    expect(result.confirmed).toBe(false);
    expect(result.attempts).toBe(1 + POLL_ATTEMPTS);
    expect(waits).toHaveLength(POLL_ATTEMPTS);
    // Still refreshes the user's dog, but does not reshuffle the deck for a
    // plan change that never happened.
    expect(dependencies.refreshMyDog).toHaveBeenCalledTimes(1);
    expect(dependencies.refreshAfterConfirmed).not.toHaveBeenCalled();
  });

  it("treats a failing sync like FREE, reports it, and never throws", async () => {
    const failure = new Error("RevenueCat is down");
    const sync = jest
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(premium);
    const { dependencies } = build({ sync });

    const result = await runPremiumActivation("restore", dependencies);

    expect(result).toMatchObject({ confirmed: true, attempts: 2 });
    expect(dependencies.reportError).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({
        scope: "premium-activation.sync",
        source: "restore",
      }),
    );
  });

  it("resolves with confirmed false when every call fails", async () => {
    const { dependencies } = build({
      sync: jest.fn().mockRejectedValue(new Error("offline")),
    });

    await expect(
      runPremiumActivation("purchase", dependencies),
    ).resolves.toMatchObject({ confirmed: false, attempts: 1 + POLL_ATTEMPTS });
    expect(dependencies.reportError).toHaveBeenCalledTimes(1 + POLL_ATTEMPTS);
  });

  it("still asks the server when clearing local state throws", async () => {
    const { dependencies } = build({
      clearLikeLimit: jest.fn(() => {
        throw new Error("store gone");
      }),
      endLikeLimitLiveStatus: jest.fn().mockRejectedValue(new Error("no")),
    });

    const result = await runPremiumActivation("purchase", dependencies);

    expect(result.confirmed).toBe(true);
    expect(dependencies.reportError).toHaveBeenCalledTimes(2);
  });

  it("does not throw when the final refresh fails", async () => {
    const { dependencies } = build({
      refreshMyDog: jest.fn().mockRejectedValue(new Error("network")),
    });

    await expect(
      runPremiumActivation("purchase", dependencies),
    ).resolves.toMatchObject({ confirmed: true });
    expect(dependencies.reportError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ scope: "premium-activation.refresh" }),
    );
  });
});
