import type { PostHogSessionReplayConfig } from "posthog-react-native";

type SessionReplayInputs = {
  /** `EXPO_PUBLIC_POSTHOG_SESSION_REPLAY`, as the raw string or unset. */
  flag?: string;
  env: "development" | "production";
  /** `EXPO_PUBLIC_MAESTRO_E2E`: "1" on the builds the e2e flows drive. */
  maestroE2E?: string;
};

const TRUTHY = new Set(["1", "true", "on", "yes"]);
const FALSY = new Set(["0", "false", "off", "no"]);

/**
 * Whether this build records sessions.
 *
 * An explicit flag always wins, so a developer can turn replay on in a debug
 * build to try the masking, or off in a production one in an emergency. With
 * no flag it is on for production builds and off for everything else, and it
 * is never on in a Maestro build: the e2e flows type fake emails and codes,
 * and a recording of a robot is cost with no signal.
 */
export const resolveSessionReplayEnabled = ({
  flag,
  env,
  maestroE2E,
}: SessionReplayInputs): boolean => {
  const normalized = flag?.trim().toLowerCase();

  if (normalized && TRUTHY.has(normalized)) return maestroE2E !== "1";
  if (normalized && FALSY.has(normalized)) return false;

  return env === "production" && maestroE2E !== "1";
};

/**
 * How much of the app's use is recorded. These two numbers are the whole cost
 * of session replay, and both can change with an OTA update.
 *
 * A frame is a full screenshot. iOS takes it on the main thread, 30 to 40 ms
 * each, so anything moving at that moment skips two or three frames.
 */

/**
 * Share of sessions recorded, from 0 to 1. The SDK picks by session id, so a
 * session is recorded whole or not at all, and one that isn't costs nothing.
 * This wins over the sampling set in the PostHog project settings.
 */
export const REPLAY_SAMPLE_RATE = 0.1;

/** At most one frame per this many milliseconds while the screen changes. */
export const REPLAY_FRAME_INTERVAL_MS = 1000;

/**
 * What a recording is allowed to show.
 *
 * - Text inputs are masked: the email field, the OTP cells, the chat composer.
 * - Images are not masked: every photo in the app is a dog, which is what the
 *   deck, the cards and the profile are for, and masking them would blank the
 *   screens being studied. The React Native SDK has no way to unmask one
 *   image view while masking the rest, so this is all-or-nothing. Everything
 *   a person types or reads (conversations, email, code) is covered by
 *   `<PostHogMaskView>` and the text-input mask instead.
 * - Sandboxed system views (photo picker, contact picker) are masked.
 * - Console logs and network telemetry are not captured: neither is needed to
 *   follow a route through the app, and request URLs and bodies are where an
 *   email or a token would leak.
 */
export const SESSION_REPLAY_CONFIG: PostHogSessionReplayConfig = {
  maskAllTextInputs: true,
  maskAllImages: false,
  maskAllSandboxedViews: true,
  captureLog: false,
  captureNetworkTelemetry: false,
  throttleDelayMs: REPLAY_FRAME_INTERVAL_MS,
};

/**
 * The rules above plus how many sessions they apply to. Only production is
 * sampled: a development build records when somebody turned the flag on to look
 * at a recording, and missing nine out of ten would make that useless.
 */
export const resolveSessionReplayConfig = (
  env: SessionReplayInputs["env"],
): PostHogSessionReplayConfig => ({
  ...SESSION_REPLAY_CONFIG,
  sampleRate: env === "production" ? REPLAY_SAMPLE_RATE : 1,
});
