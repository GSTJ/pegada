import {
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
