import { holdSuccessOverlay } from "./success-hold";

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

const track = (promise: Promise<void>) => {
  const state = { closed: false };

  promise.then(() => {
    state.closed = true;
  });

  return state;
};

it("holds for the minimum even when the server answers at once", async () => {
  const { done } = holdSuccessOverlay(Promise.resolve({ confirmed: true }));
  const state = track(done);

  await jest.advanceTimersByTimeAsync(1400);
  expect(state.closed).toBe(false);

  await jest.advanceTimersByTimeAsync(200);
  expect(state.closed).toBe(true);
});

it("closes when the server answers between the minimum and the cap", async () => {
  let answer: (value: unknown) => void = () => undefined;
  const activation = new Promise((resolve) => {
    answer = resolve;
  });
  const state = track(holdSuccessOverlay(activation).done);

  await jest.advanceTimersByTimeAsync(2000);
  expect(state.closed).toBe(false);

  answer({ confirmed: true });
  await jest.advanceTimersByTimeAsync(0);
  expect(state.closed).toBe(true);
});

it("gives up waiting at the cap while the activation keeps going", async () => {
  const activation = new Promise(() => undefined);
  const state = track(holdSuccessOverlay(activation).done);

  await jest.advanceTimersByTimeAsync(3400);
  expect(state.closed).toBe(false);

  await jest.advanceTimersByTimeAsync(200);
  expect(state.closed).toBe(true);
});

it("treats a failed activation as an answer", async () => {
  const state = track(
    holdSuccessOverlay(Promise.reject(new Error("offline"))).done,
  );

  await jest.advanceTimersByTimeAsync(1600);
  expect(state.closed).toBe(true);
});

it("cancel closes it and clears the timers", async () => {
  const { cancel, done } = holdSuccessOverlay(new Promise(() => undefined));
  const state = track(done);

  cancel();
  await jest.advanceTimersByTimeAsync(0);

  expect(state.closed).toBe(true);
  expect(jest.getTimerCount()).toBe(0);
});
