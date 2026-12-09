import {
  startUnlockRetries,
  UNLOCK_RETRY_DELAYS_MS,
} from "./use-refetch-until-unlocked";

jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  useUnsafeIsPremium: () => true,
}));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const advance = async (ms: number) => {
  await jest.advanceTimersByTimeAsync(ms);
};

test("backs off 1s, 2s, 4s, 8s and ends near twenty seconds in all", () => {
  expect(UNLOCK_RETRY_DELAYS_MS.slice(0, 4)).toStrictEqual([
    1000, 2000, 4000, 8000,
  ]);
  expect(UNLOCK_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0)).toBe(20_000);
});

test("refetches on the backoff while the server still says locked", async () => {
  const refetch = jest.fn(async () => undefined);
  startUnlockRetries(refetch, () => true);

  await advance(999);
  expect(refetch).not.toHaveBeenCalled();
  await advance(1);
  expect(refetch).toHaveBeenCalledTimes(1);

  // Second try comes two seconds after the first, not one.
  await advance(1999);
  expect(refetch).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(refetch).toHaveBeenCalledTimes(2);

  await advance(60_000);
  expect(refetch).toHaveBeenCalledTimes(UNLOCK_RETRY_DELAYS_MS.length);
});

test("stops as soon as the server lets go", async () => {
  const refetch = jest.fn(async () => undefined);
  let locked = true;
  startUnlockRetries(refetch, () => locked);

  await advance(1000);
  locked = false;
  await advance(60_000);

  expect(refetch).toHaveBeenCalledTimes(1);
});

test("keeps trying through a failed refetch", async () => {
  const refetch = jest
    .fn<Promise<unknown>, []>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(undefined);
  startUnlockRetries(refetch, () => true);

  await advance(3000);

  expect(refetch).toHaveBeenCalledTimes(2);
});

test("stops when cancelled, as when the screen goes away", async () => {
  const refetch = jest.fn(async () => undefined);
  const stop = startUnlockRetries(refetch, () => true);

  stop();
  await advance(60_000);

  expect(refetch).not.toHaveBeenCalled();
});
