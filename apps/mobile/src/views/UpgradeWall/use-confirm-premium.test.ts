jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { track: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));

import { CONFIRM_ATTEMPTS, pollPremiumConfirmation } from "./use-confirm-premium";

const sleep = jest.fn(async () => undefined);

beforeEach(() => {
  sleep.mockClear();
});

test("confirms on the first PREMIUM answer and reports the lag", async () => {
  const sync = jest.fn(async () => ({ plan: "PREMIUM" }));
  const invalidate = jest.fn();
  const times = [1000, 1400];

  const lag = await pollPremiumConfirmation({
    invalidate,
    now: () => times.shift() ?? 0,
    sleep,
    sync,
  });

  expect(lag).toBe(400);
  expect(sync).toHaveBeenCalledTimes(1);
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(sleep).not.toHaveBeenCalled();
});

test("polls again while the server still says FREE", async () => {
  const sync = jest
    .fn<Promise<{ plan: string }>, []>()
    .mockResolvedValueOnce({ plan: "FREE" })
    .mockResolvedValueOnce({ plan: "FREE" })
    .mockResolvedValueOnce({ plan: "PREMIUM" });

  const lag = await pollPremiumConfirmation({
    invalidate: jest.fn(),
    sleep,
    sync,
  });

  expect(lag).not.toBeNull();
  expect(sync).toHaveBeenCalledTimes(3);
  expect(sleep).toHaveBeenCalledTimes(2);
});

test("keeps trying through a failed sync", async () => {
  const sync = jest
    .fn<Promise<{ plan: string }>, []>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ plan: "PREMIUM" });

  const lag = await pollPremiumConfirmation({
    invalidate: jest.fn(),
    sleep,
    sync,
  });

  expect(lag).not.toBeNull();
  expect(sync).toHaveBeenCalledTimes(2);
});

test("gives up with null after the attempt budget, without invalidating", async () => {
  const sync = jest.fn(async () => ({ plan: "FREE" }));
  const invalidate = jest.fn();

  const lag = await pollPremiumConfirmation({ invalidate, sleep, sync });

  expect(lag).toBeNull();
  expect(sync).toHaveBeenCalledTimes(CONFIRM_ATTEMPTS);
  expect(sleep).toHaveBeenCalledTimes(CONFIRM_ATTEMPTS - 1);
  expect(invalidate).not.toHaveBeenCalled();
});
