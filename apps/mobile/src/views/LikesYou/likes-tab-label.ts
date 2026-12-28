import type { TFunction } from "i18next";

import { MAX_BADGE } from "./use-likes-received";

/**
 * What VoiceOver and TalkBack say for the Likes tab. The badge is drawn, not
 * read, so the count goes in the label. Past `MAX_BADGE` the server stops
 * counting, so it says "more than 99", the same thing the badge shows.
 */
export const getLikesTabLabel = (count: number, t: TFunction) => {
  if (!count) return t("likesYou.tabLabel");
  if (count > MAX_BADGE)
    return t("likesYou.tabLabelOverMax", { max: MAX_BADGE });
  return t("likesYou.tabLabelWithCount", { count });
};
