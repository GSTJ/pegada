import { useSelector } from "react-redux";

import { getCurrentCard, getDeckMeta } from "@/store/selectors";

import { getDistanceBanner } from "./banner-state";
import { useDistanceBannerDismissed } from "./dismissed-store";

/**
 * The "Pegada is new here" notice the deck should show right now, or null.
 * Only the area-wide case gets a notice: a single card past the radius says so
 * in its own distance chip.
 */
export const useDistanceBanner = () => {
  const dismissed = useDistanceBannerDismissed();
  const topCard = useSelector(getCurrentCard);
  const meta = useSelector(getDeckMeta);

  if (dismissed) return null;

  const banner = getDistanceBanner({
    city: meta?.city,
    distance: topCard?.distance,
    preferredRadiusKm: meta?.preferredRadiusKm,
    reason: meta?.reason,
  });

  return banner?.kind === "nearest" ? banner : null;
};
