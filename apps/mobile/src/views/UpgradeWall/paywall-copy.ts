import type { PaywallTrigger } from "@pegada/shared/analytics/events";

/** The trigger buckets that have their own words. The rest share `default`. */
export const COPY_KEYS = {
  default: {
    headline: "plans.upgradeWall.byTrigger.default.headline",
    subtitle: "plans.upgradeWall.byTrigger.default.subtitle",
  },
  like_limit: {
    headline: "plans.upgradeWall.byTrigger.like_limit.headline",
    subtitle: "plans.upgradeWall.byTrigger.like_limit.subtitle",
  },
  likes_you: {
    headline: "plans.upgradeWall.byTrigger.likes_you.headline",
    subtitle: "plans.upgradeWall.byTrigger.likes_you.subtitle",
  },
  new_match: {
    headline: "plans.upgradeWall.byTrigger.new_match.headline",
    subtitle: "plans.upgradeWall.byTrigger.new_match.subtitle",
  },
  onboarding: {
    headline: "plans.upgradeWall.byTrigger.onboarding.headline",
    subtitle: "plans.upgradeWall.byTrigger.onboarding.subtitle",
  },
  remove_ads: {
    headline: "plans.upgradeWall.byTrigger.remove_ads.headline",
    subtitle: "plans.upgradeWall.byTrigger.remove_ads.subtitle",
  },
  swipe_back: {
    headline: "plans.upgradeWall.byTrigger.swipe_back.headline",
    subtitle: "plans.upgradeWall.byTrigger.swipe_back.subtitle",
  },
} as const;

type CopyBucket = keyof typeof COPY_KEYS;

/**
 * `profile_plan` and `other` (and anything a caller invents) read the default
 * copy. Takes a plain string so a trigger nobody has copy for still resolves.
 */
export const getCopyBucket = (trigger: PaywallTrigger | string): CopyBucket => {
  switch (trigger) {
    case "like_limit":
    case "likes_you":
    case "new_match":
    case "onboarding":
    case "remove_ads":
    case "swipe_back":
      return trigger;
    default:
      return "default";
  }
};

export const getCopyKeys = (trigger: PaywallTrigger | string) =>
  COPY_KEYS[getCopyBucket(trigger)];

export type CopyOverride = { headline?: string; subtitle?: string };

const asText = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0 ? value : undefined;

/**
 * Copy a RevenueCat offering can carry for a trigger and language, at
 * `metadata.copy[trigger][language]`, so wording can change without a release.
 * Looks for the exact language (`pt-BR`), then its base (`pt`). A missing or
 * malformed entry is no override at all, and the shipped i18n copy is used.
 */
export const getCopyOverride = (
  metadata: unknown,
  trigger: PaywallTrigger | string,
  language: string,
): CopyOverride => {
  if (typeof metadata !== "object" || metadata === null) return {};

  const copy: unknown = Reflect.get(metadata, "copy");

  if (typeof copy !== "object" || copy === null) return {};

  const forTrigger: unknown = Reflect.get(copy, trigger);

  if (typeof forTrigger !== "object" || forTrigger === null) return {};

  const base = language.split("-")[0] ?? language;
  const entry: unknown =
    Reflect.get(forTrigger, language) ?? Reflect.get(forTrigger, base);

  if (typeof entry !== "object" || entry === null) return {};

  return {
    headline: asText(Reflect.get(entry, "headline")),
    subtitle: asText(Reflect.get(entry, "subtitle")),
  };
};

/**
 * Fills `{{name}}` style placeholders in an offering's copy override, so the
 * remote words get the same params the shipped i18n copy does. An unknown
 * placeholder stays as written rather than turning into "undefined".
 */
export const interpolateCopy = (
  text: string | undefined,
  params: Record<string, string>,
): string | undefined =>
  text?.replaceAll(/{{\s*(\w+)\s*}}/g, (match, key: string) =>
    Object.hasOwn(params, key) ? (params[key] ?? match) : match,
  );
