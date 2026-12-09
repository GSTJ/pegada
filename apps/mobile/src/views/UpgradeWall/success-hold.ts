/** The success overlay never closes faster than this, so it does not flash. */
export const SUCCESS_MIN_MS = 1500;
/** And never holds the screen longer than this waiting on the server. */
export const SUCCESS_CAP_MS = 3500;

type HoldOptions = {
  minMs?: number;
  capMs?: number;
};

/**
 * Resolves when the success overlay should close: once the server's first
 * answer is in (`activation`), but no sooner than `minMs` and no later than
 * `capMs`. The activation itself is never cancelled, so the polling goes on in
 * the background after the screen is gone.
 */
export const holdSuccessOverlay = (
  activation: Promise<unknown>,
  { minMs = SUCCESS_MIN_MS, capMs = SUCCESS_CAP_MS }: HoldOptions = {},
): { cancel: () => void; done: Promise<void> } => {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let settle: () => void = () => undefined;

  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      timers.add(setTimeout(resolve, ms));
    });

  const done = new Promise<void>((resolve) => {
    settle = resolve;

    const answered = activation.then(
      () => undefined,
      () => undefined,
    );

    Promise.all([Promise.race([answered, wait(capMs)]), wait(minMs)])
      .then(() => {
        resolve();
      })
      .catch(() => {
        resolve();
      });
  });

  return {
    cancel: () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      settle();
    },
    done,
  };
};
