import { FREE_DAILY_SWIPE_LIMIT } from "@pegada/shared/constants/constants";

import { getFreeDailyLikeLimit } from "@/services/free-daily-like-limit";

/** What a plan gets for one feature, as the table draws it. */
export type BenefitCell =
  | { kind: "included" }
  | { kind: "none" }
  | { kind: "limit"; value: number }
  | { kind: "unlimited" };

export type BenefitRowId =
  | "likes"
  | "likes_you"
  | "no_ads"
  | "seen_first"
  | "undo";

export type BenefitRow = {
  id: BenefitRowId;
  labelKey:
    | "plans.comparison.rows.likes"
    | "plans.comparison.rows.likesYou"
    | "plans.comparison.rows.noAds"
    | "plans.comparison.rows.seenFirst"
    | "plans.comparison.rows.undo";
  free: () => BenefitCell;
  premium: BenefitCell;
  /** The triggers whose reason to upgrade is this row. */
  highlightFor: readonly string[];
};

/**
 * The one list the comparison table is drawn from: Free against Premium, in
 * the order people care about. Adding a benefit is adding a row here and its
 * label under `plans.comparison.rows`.
 *
 * The free like limit is read from the live value the API reported, which
 * starts at the compiled-in `FREE_DAILY_SWIPE_LIMIT`, so the table never
 * promises a number the server has since changed.
 */
export const PREMIUM_BENEFITS: readonly BenefitRow[] = [
  {
    id: "likes",
    labelKey: "plans.comparison.rows.likes",
    free: () => ({
      kind: "limit",
      value: getFreeDailyLikeLimit() || FREE_DAILY_SWIPE_LIMIT,
    }),
    premium: { kind: "unlimited" },
    highlightFor: ["like_limit"],
  },
  {
    id: "undo",
    labelKey: "plans.comparison.rows.undo",
    free: () => ({ kind: "none" }),
    premium: { kind: "included" },
    highlightFor: ["swipe_back"],
  },
  {
    id: "likes_you",
    labelKey: "plans.comparison.rows.likesYou",
    free: () => ({ kind: "none" }),
    premium: { kind: "included" },
    highlightFor: ["likes_you"],
  },
  {
    id: "seen_first",
    labelKey: "plans.comparison.rows.seenFirst",
    free: () => ({ kind: "none" }),
    premium: { kind: "included" },
    highlightFor: ["new_match", "onboarding"],
  },
  {
    id: "no_ads",
    labelKey: "plans.comparison.rows.noAds",
    free: () => ({ kind: "none" }),
    premium: { kind: "included" },
    highlightFor: ["remove_ads", "ad_close"],
  },
];

/** The rows with the free cell resolved and the trigger's row marked. */
export const getComparisonRows = (trigger: string) =>
  PREMIUM_BENEFITS.map((row) => ({
    free: row.free(),
    highlighted: row.highlightFor.includes(trigger),
    id: row.id,
    labelKey: row.labelKey,
    premium: row.premium,
  }));
