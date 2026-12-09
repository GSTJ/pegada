import { useState } from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";

import { CloseIcon, styles as pickerStyles } from "@/components/Picker/styles";
import { Text } from "@/components/text";
import { getCurrentCard, getDeckMeta } from "@/store/selectors";

import { getDistanceBanner } from "./banner-state";
import { DismissButton, styles } from "./styles";

/**
 * Says how far the dogs on top really are when the deck had to reach past the
 * person's own radius, and, where it knows the city, that Pegada is new there.
 * Every number is the card's or the server's own; nothing here is estimated.
 *
 * Dismissed for the rest of the session: it is context, not a task.
 *
 * It floats over the top of the deck instead of sitting above it, so it
 * appearing and going never resizes the cards under it.
 */
export const DistanceBanner = () => {
  const { t } = useTranslation();
  const [dismissed, setDismissed] = useState(false);
  const topCard = useSelector(getCurrentCard);
  const meta = useSelector(getDeckMeta);

  const banner = getDistanceBanner({
    city: meta?.city,
    distance: topCard?.distance,
    preferredRadiusKm: meta?.preferredRadiusKm,
    reason: meta?.reason,
  });

  if (!banner || dismissed) return null;

  return (
    <View testID="distance-banner" style={styles.container}>
      <Text fontSize="xs" style={styles.message}>
        {banner.kind === "nearest"
          ? t("distanceBanner.nearest", { city: banner.city, km: banner.km })
          : t("distanceBanner.beyond", {
              km: banner.km,
              radius: banner.radiusKm,
            })}
      </Text>
      <DismissButton
        testID="distance-banner-dismiss"
        accessibilityRole="button"
        accessibilityLabel={t("distanceBanner.dismiss")}
        onPress={() => setDismissed(true)}
        style={styles.dismiss}
      >
        <CloseIcon width={10} height={10} style={pickerStyles.closeIcon} />
      </DismissButton>
    </View>
  );
};
