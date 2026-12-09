import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";

import { usePlanStatus } from "@/hooks/use-payments";
import { getRemainingLikes } from "@/store/selectors";

import { shouldShowLikesLeft } from "./visibility";

export type LikesLeftBadge = { count: number; label: string };

/**
 * How many free likes are left, as a small count on the like button, from the
 * point where the wall is close enough to be worth knowing about. It sits on
 * the button it is about, so it takes no row of its own and the card keeps
 * its full size.
 */
export const useLikesLeftBadge = (): LikesLeftBadge | undefined => {
  const { t } = useTranslation();
  const remaining = useSelector(getRemainingLikes);
  // Anything but a confirmed free plan hides it: an unknown plan is not the
  // moment to nudge anyone towards a paywall.
  const isPremium = usePlanStatus() !== "free";

  if (
    !shouldShowLikesLeft({ isPremium, remaining }) ||
    typeof remaining !== "number"
  ) {
    return undefined;
  }

  return {
    count: remaining,
    label: t("likesLeft.count", { count: remaining }),
  };
};
