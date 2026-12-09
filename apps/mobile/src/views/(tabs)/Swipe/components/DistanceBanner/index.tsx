import { View } from "react-native";

import { useTranslation } from "react-i18next";

import { CloseIcon, styles as pickerStyles } from "@/components/Picker/styles";
import { Text } from "@/components/text";

import { formatBannerDistance, getDeviceDistanceUnit } from "./distance-unit";
import { dismissDistanceBanner } from "./dismissed-store";
import { DismissButton, styles } from "./styles";
import { useDistanceBanner } from "./use-distance-banner";

/**
 * Says how far the dogs on top really are when the deck had to reach past the
 * person's own radius, and, where it knows the city, that Pegada is new there.
 * Every number is the card's or the server's own; nothing here is estimated.
 * Distances come in the device's unit (miles in the US and UK), the same one
 * Preferences and the card use.
 *
 * Dismissed for the rest of the session: it is context, not a task.
 *
 * It floats over the top of the deck instead of sitting above it, so it
 * appearing and going never resizes the cards under it. The card's own
 * distance chip hides while it is up (it states the same number), which is
 * also what keeps the chip from poking out from under it.
 */
export const DistanceBanner = () => {
  const { t, i18n } = useTranslation();
  const banner = useDistanceBanner();

  if (!banner) return null;

  const unit = getDeviceDistanceUnit();
  const distance = formatBannerDistance(banner.distanceKm, {
    locale: i18n.language,
    unit,
  });

  return (
    <View testID="distance-banner" style={styles.container}>
      <Text fontSize="xs" style={styles.message}>
        {banner.kind === "nearest"
          ? t("distanceBanner.nearest", { city: banner.city, distance })
          : t("distanceBanner.beyond", {
              distance,
              radius: formatBannerDistance(banner.radiusKm, {
                locale: i18n.language,
                unit,
              }),
            })}
      </Text>
      <DismissButton
        testID="distance-banner-dismiss"
        accessibilityRole="button"
        accessibilityLabel={t("distanceBanner.dismiss")}
        onPress={dismissDistanceBanner}
        style={styles.dismiss}
      >
        <CloseIcon width={10} height={10} style={pickerStyles.closeIcon} />
      </DismissButton>
    </View>
  );
};
