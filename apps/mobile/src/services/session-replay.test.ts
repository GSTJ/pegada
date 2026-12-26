import {
  REPLAY_FRAME_INTERVAL_MS,
  REPLAY_SAMPLE_RATE,
  resolveSessionReplayConfig,
  resolveSessionReplayEnabled,
  SESSION_REPLAY_CONFIG,
} from "./session-replay";

describe("resolveSessionReplayEnabled", () => {
  it("is on for production builds with no flag", () => {
    expect(resolveSessionReplayEnabled({ env: "production" })).toBe(true);
  });

  it("is off for development builds with no flag", () => {
    expect(resolveSessionReplayEnabled({ env: "development" })).toBe(false);
  });

  it("is off in a Maestro build even in production", () => {
    expect(
      resolveSessionReplayEnabled({ env: "production", maestroE2E: "1" }),
    ).toBe(false);
  });

  it("lets an explicit flag switch it on in development", () => {
    expect(resolveSessionReplayEnabled({ flag: "1", env: "development" })).toBe(
      true,
    );
    expect(
      resolveSessionReplayEnabled({ flag: "true", env: "development" }),
    ).toBe(true);
  });

  it("lets an explicit flag switch it off in production", () => {
    expect(resolveSessionReplayEnabled({ flag: "0", env: "production" })).toBe(
      false,
    );
    expect(
      resolveSessionReplayEnabled({ flag: "false", env: "production" }),
    ).toBe(false);
  });

  it("never records a Maestro build, flag or not", () => {
    expect(
      resolveSessionReplayEnabled({
        flag: "1",
        env: "production",
        maestroE2E: "1",
      }),
    ).toBe(false);
  });

  it("ignores a flag it does not understand", () => {
    expect(
      resolveSessionReplayEnabled({ flag: "maybe", env: "production" }),
    ).toBe(true);
    expect(
      resolveSessionReplayEnabled({ flag: "maybe", env: "development" }),
    ).toBe(false);
  });
});

describe("SESSION_REPLAY_CONFIG", () => {
  it("masks text inputs and sandboxed views", () => {
    expect(SESSION_REPLAY_CONFIG.maskAllTextInputs).toBe(true);
    expect(SESSION_REPLAY_CONFIG.maskAllSandboxedViews).toBe(true);
  });
});

describe("resolveSessionReplayConfig", () => {
  it("samples production and records every development session", () => {
    expect(resolveSessionReplayConfig("production").sampleRate).toBe(
      REPLAY_SAMPLE_RATE,
    );
    expect(resolveSessionReplayConfig("development").sampleRate).toBe(1);
  });

  it.each(["production", "development"] as const)(
    "hides the same things in a %s build",
    (env) => {
      expect(resolveSessionReplayConfig(env)).toMatchObject({
        maskAllTextInputs: true,
        maskAllImages: false,
        maskAllSandboxedViews: true,
        captureLog: false,
        captureNetworkTelemetry: false,
      });
    },
  );

  // The SDK drops a value it can't read without a word: a rate outside 0 to 1
  // records everybody, a fraction of a millisecond goes back to its default.
  it("uses numbers the SDK accepts", () => {
    expect(REPLAY_SAMPLE_RATE).toBeGreaterThanOrEqual(0);
    expect(REPLAY_SAMPLE_RATE).toBeLessThanOrEqual(1);
    expect(Number.isInteger(REPLAY_FRAME_INTERVAL_MS)).toBe(true);
  });
});
