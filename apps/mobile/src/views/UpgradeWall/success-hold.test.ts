import { holdSuccessOverlay } from "./success-hold";

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

const track = (promise: Promise<void>) => {
  const state = { closed: false };

  promise
    .then(() => {
      state.closed = true;
    })
    .catch(() => undefined);

  return state;
};

test("holds for the minimum even when the server answers at once", async () => {
  const { done } = holdSuccessOverlay(Promise.resolve({ confirmed: true }));
  const state = track(done);

  await jest.advanceTimersByTimeAsync(1400);
  expect(state.closed).toBe(false);

  await jest.advanceTimersByTimeAsync(200);
  expect(state.closed).toBe(true);
});

test("closes when the server answers between the minimum and the cap", async () => {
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

test("gives up waiting at the cap while the activation keeps going", async () => {
  const activation = new Promise(() => {
    // Never settles: the server never answers.
  });
  const state = track(holdSuccessOverlay(activation).done);

  await jest.advanceTimersByTimeAsync(3400);
  expect(state.closed).toBe(false);

  await jest.advanceTimersByTimeAsync(200);
  expect(state.closed).toBe(true);
});

test("treats a failed activation as an answer", async () => {
  const failed = Promise.reject(new Error("offline"));
  const state = track(holdSuccessOverlay(failed).done);

  await jest.advanceTimersByTimeAsync(1600);
  expect(state.closed).toBe(true);
});

test("cancel closes it and clears the timers", async () => {
  const pending = new Promise(() => {
    // Never settles: cancel is the only way out.
  });
  const { cancel, done } = holdSuccessOverlay(pending);
  const state = track(done);

  cancel();
  await jest.advanceTimersByTimeAsync(0);

  expect(state.closed).toBe(true);
  expect(jest.getTimerCount()).toBe(0);
});
