import { FREE_DAILY_SWIPE_LIMIT } from "@pegada/shared/constants/constants";
import semver from "semver";
import { z } from "zod";

/**
 * Throwing inside `refine` was never caught by `safeParse`: zod lets an
 * exception from a refinement escape, so the "safe" call was only safe for
 * strings that were already valid. Returning a boolean keeps the same message
 * on an invalid `MIN_APP_VERSION` at boot and makes `safeParse` usable on the
 * version header, which arrives from a client and can be anything.
 */
export const semverSchema = z
  .string()
  .refine((version) => semver.valid(version) !== null, {
    message: "Invalid version",
  });

/**
 * A semver that is allowed to be absent.
 *
 * An empty string counts as absent on purpose. Vercel keeps a variable in the
 * project once it has been added, so blanking the value is how someone turns a
 * gate back off, and that has to mean the same thing as never setting it.
 */
export const optionalSemverSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  semverSchema.optional(),
);

/**
 * How many likes a free account gets in a rolling 24 hours.
 *
 * Never throws. This number decides whether a swipe is accepted, and an
 * operator fat fingering the variable must not take the whole API down at
 * boot: anything that is not a positive whole number falls back to the value
 * the app has always used. Blank counts as unset for the same reason the
 * version floors do, because Vercel keeps a variable once it has been added
 * and clearing the box is how someone puts the default back.
 */
export const freeDailyLikeLimitSchema = z
  .preprocess(
    (value) => (value === "" ? undefined : value),
    z.coerce.number().int().positive().optional(),
  )
  .catch(undefined)
  .transform((value) => value ?? FREE_DAILY_SWIPE_LIMIT);

const configSchema = z.object({
  /** GENERAL */
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  /**
   * POSTHOG (analytics + error tracking + feature flags)
   *
   * `POSTHOG_KEY` is the shared GSTJ variable name; `POSTHOG_API_KEY` is what
   * this project's environments already set. Both optional: without a key
   * `magic-observability` hands back a silent no-op client, so a fresh clone
   * and the test suite boot without a PostHog project instead of throwing
   * here at import time.
   */
  POSTHOG_KEY: z.string().optional(),
  POSTHOG_API_KEY: z.string().optional(),
  POSTHOG_HOST: z.string().optional(),
  /** Set by Vercel. The commit an error came from, sent as its release. */
  VERCEL_GIT_COMMIT_SHA: z.string().optional(),

  /** SERVER */
  PORT: z.coerce.number().default(3009),

  /** AUTH */
  JWT_SECRET: z.string(),

  /**
   * AWS (legacy image upload path). Shipped app binaries presign PUTs
   * against S3 via `image.signedUrl` and derive the public URL from the
   * presigned host, so this path must stay byte-identical until every
   * binary in the wild is on the R2 path (see R2 block below).
   */
  AWS_ACCESS_KEY_ID: z.string(),
  AWS_SECRET_ACCESS_KEY: z.string(),
  AWS_REGION: z.string(),
  AWS_S3_BUCKET_NAME: z.string(),
  /**
   * Dev/e2e only: point the S3 client at a local S3-compatible endpoint
   * (MinIO from packages/database/docker-compose.yml) so image uploads
   * work without real AWS credentials. Never set in production.
   */
  AWS_S3_ENDPOINT: z.string().optional(),

  /**
   * CLOUDFLARE R2 (new image upload path, used by `image.signedUpload`).
   * All optional: when endpoint/keys/public base URL aren't all set
   * (dev/e2e), signedUpload falls back to the legacy S3/MinIO path above,
   * so local behavior is unchanged without extra setup.
   */
  /** R2 account S3 API endpoint (https://<account_id>.r2.cloudflarestorage.com). */
  R2_ENDPOINT: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_NAME: z.string().default("pegava"),
  /**
   * Public base URL R2 object keys are served from — the bucket's custom
   * domain (https://images.pegada.app). Used to build the URL written to
   * the DB after an upload (`${PUBLIC_IMAGES_BASE_URL}/${key}`).
   */
  PUBLIC_IMAGES_BASE_URL: z.string().optional(),

  /**
   * MAIL (Cloudflare Email Service — https://developers.cloudflare.com/email-service).
   * Optional so local/e2e boot doesn't need real creds: magic emails skip
   * sending, and sendMail() throws loudly if it ever tries to send without them.
   */
  MAIL_USER: z.string(),
  MAIL_NAME: z.string(),
  CLOUDFLARE_ACCOUNT_ID: z.string().optional(),
  CLOUDFLARE_EMAIL_API_TOKEN: z.string().optional(),

  /** PUSH (Expo access token for send + receipt consumers) */
  EXPO_ACCESS_TOKEN: z.string().optional(),

  /**
   * IMAGE MODERATION
   *
   * `off` skips the provider call entirely. `shadow` calls it, records the
   * verdict and publishes the photo anyway, which is how the false positive
   * rate gets measured before anyone's photo is held back. `enforce` is the
   * only mode where a verdict can reject an image.
   *
   * Default `off` so a fresh clone, the test suite and any environment that
   * has not been given a provider key behave exactly as they did before.
   */
  IMAGE_MODERATION_MODE: z.enum(["off", "shadow", "enforce"]).default("off"),
  /**
   * `<provider>/<model-id>`, resolved in `image-moderation-service.ts`.
   * Swapping providers is an environment change rather than a deploy.
   *
   * Pinned to a model id rather than an alias such as
   * `gemini-flash-lite-latest`, because the cost estimate is keyed on this
   * exact string: an alias that moves under us prices every photo wrong
   * without anything failing. The cost of pinning is that a retired id has to
   * be replaced here, which is what happened to `gemini-2.5-flash-lite`.
   */
  IMAGE_MODERATION_MODEL: z.string().default("google/gemini-3.5-flash-lite"),
  /**
   * Provider keys, both optional: whichever one the configured model needs
   * has to be set, and a missing key is reported as a moderation error rather
   * than a boot failure, so an unset key never takes the API down.
   */
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),

  /**
   * CRON
   *
   * Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}` on every
   * scheduled invocation. Optional so a fresh clone and the test suite boot
   * without it, but the cron route refuses every request while it is unset:
   * an endpoint that enqueues pushes must never be open because a variable is
   * missing.
   */
  CRON_SECRET: z.string().optional(),

  /**
   * REVENUECAT
   *
   * The value pasted into the subscriptions webhook's "Authorization header
   * value" box, sent back to us verbatim on every delivery. A plain shared
   * secret on purpose: the previous check verified a signed token with a thirty
   * day maximum age, so a working webhook silently stopped being one a month
   * after it was set up. Optional so a fresh clone and the test suite boot
   * without it. While it is unset the route accepts nothing it did not already
   * accept: the older token check is the only way in.
   */
  REVENUECAT_WEBHOOK_SECRET: z.string().optional(),

  /**
   * RevenueCat's secret REST API key (a `sk_` key, read access to customers is
   * enough). `PaymentService.syncFromRevenueCat` uses it to ask RevenueCat
   * whether the signed-in user is subscribed, so a new buyer is premium on the
   * server the moment the purchase sheet closes instead of whenever the
   * webhook lands. Server only: never give it an `EXPO_PUBLIC_` name. Optional
   * so a fresh clone and the test suite boot without it; while it is unset the
   * sync returns the plan already in the database and the app falls back to
   * waiting for the webhook.
   */
  REVENUECAT_SECRET_API_KEY: z.string().optional(),

  /**
   * APP
   *
   * The oldest build allowed to keep running. Anything below it gets the
   * blocking update screen instead of the app.
   *
   * `MIN_APP_VERSION` is the floor both stores share. The per platform pair
   * exists because approvals do not land together: a build can be live on the
   * App Store while the same build is still in review on Google Play, and
   * raising one global floor in that window locks every Android user out of an
   * app they have no way to update yet. Raise the platform that shipped, leave
   * the other alone, and clear both once the release is out everywhere.
   *
   * Unset or empty on a platform means "no platform floor", which falls back
   * to `MIN_APP_VERSION`.
   */
  MIN_APP_VERSION: semverSchema,
  MIN_APP_VERSION_IOS: optionalSemverSchema,
  MIN_APP_VERSION_ANDROID: optionalSemverSchema,

  /**
   * FREE LIKES
   *
   * The daily like allowance for free accounts, moved by an environment
   * variable so the ceiling can be tuned against matches per swiper rather
   * than guessed once and frozen into a shipped build. Unset keeps the value
   * the app shipped with.
   */
  FREE_DAILY_LIKE_LIMIT: freeDailyLikeLimitSchema,

  /**
   * APPLE MAGIC
   *
   * APPLE_MAGIC_EMAIL accepts a single email or a comma-separated list of
   * emails. All listed emails bypass real OTP delivery and accept
   * APPLE_MAGIC_CODE during verification — required for Apple App Review and
   * Maestro E2E flows. The list form is needed for destructive flows
   * (delete-account) that must not nuke the primary review account.
   */
  APPLE_MAGIC_EMAIL: z.string().optional(),
  APPLE_MAGIC_CODE: z.string().optional(),
  /**
   * Optional regex matched against the submitted email to treat ANY matching
   * address as a magic test account. Unlike `APPLE_MAGIC_EMAIL`, every login
   * for a regex-matched address hard-deletes the existing user record first,
   * guaranteeing a fresh-onboarding state on each Maestro E2E run.
   *
   * Only honored when `NODE_ENV !== 'production'` so production traffic is
   * never affected even if a regex is accidentally configured.
   *
   * Example: `^maestro-fresh.*@pegada\.app$`
   */
  APPLE_MAGIC_EMAIL_REGEX: z.string().optional(),

  /**
   * QUEUE
   *
   * "vercel" forces Vercel Queues, "inline" forces the in-process handler.
   * Unset means: queues on Vercel (where VERCEL is "1"), inline everywhere
   * else — local dev, Maestro e2e and tests need no queue infrastructure.
   */
  QUEUE_DRIVER: z.enum(["vercel", "inline"]).optional(),
  VERCEL: z.string().optional(),

  /** MAESTRO E2E
   * When set to "1", unlocks dev-only endpoints used by the Maestro E2E
   * suite to mock RevenueCat purchase flows (RC's native purchase sheet
   * cannot be driven from CI simulators). This is gated BOTH by
   * NODE_ENV !== "production" AND this flag — belt + suspenders.
   * Never set in production environments. */
  MAESTRO_E2E: z.string().optional(),
});

const _config = configSchema.safeParse(process.env);

if (!_config.success) {
  // oxlint-disable-next-line no-console -- The process is about to throw on invalid env; this is the only way to say why.
  console.error("❌ Invalid environment variables", _config.error.format());
  throw new Error("Invalid environment variables.");
}

export const config = _config.data;

/** Parsed list of magic emails (lowercased, trimmed). Empty if unset. */
export const getMagicEmails = (): string[] => {
  if (!config.APPLE_MAGIC_EMAIL) return [];
  return config.APPLE_MAGIC_EMAIL.split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
};

/** Case-insensitive check: is `email` one of the configured magic emails? */
export const isMagicEmail = (email: string): boolean => {
  const list = getMagicEmails();
  if (list.length === 0) return false;
  return list.includes(email.trim().toLowerCase());
};
