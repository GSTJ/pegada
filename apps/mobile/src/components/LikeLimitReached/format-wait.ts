import type { TFunction } from "i18next";

/**
 * "05:12" as the countdown ticks it, spelled with units the person can read:
 * "5h 12m", or "59m" once the hours run out. The units are the locale's own
 * ("5h 12min" in Portuguese), so they live in the translations.
 */
export const formatWaitLabel = (timeLeft: string, t: TFunction) => {
  const [hours = 0, minutes = 0] = timeLeft.split(":").map(Number);

  return hours > 0
    ? t("likeLimit.timeHoursMinutes", { hours, minutes })
    : t("likeLimit.timeMinutes", { minutes });
};
