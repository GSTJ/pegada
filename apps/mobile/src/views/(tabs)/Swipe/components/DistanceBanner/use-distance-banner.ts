import { useSelector } from "react-redux";

import { getCurrentCard, getDeckMeta } from "@/store/selectors";

import { getDistanceBanner } from "./banner-state";
import { useDistanceBannerDismissed } from "./dismissed-store";

/**
 * The banner the deck should show right now, or null. One place decides it so
 * the banner and the card's distance chip can never disagree about whether the
 * banner is up.
 */
export const useDistanceBanner = () => {
  const dismissed = useDistanceBannerDismissed();
  const topCard = useSelector(getCurrentCard);
  const meta = useSelector(getDeckMeta);

  if (dismissed) return null;

  return getDistanceBanner({
    city: meta?.city,
    distance: topCard?.distance,
    preferredRadiusKm: meta?.preferredRadiusKm,
    reason: meta?.reason,
  });
};
