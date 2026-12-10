import { useEffect } from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";
import Animated, { FadeInUp, FadeOut } from "react-native-reanimated";
import { useUnistyles } from "react-native-unistyles";

import Logo from "@/assets/images/logo";
import { Text } from "@/components/text";

import { dismissDistanceBanner } from "./dismissed-store";
import { formatBannerDistance, getDeviceDistanceUnit } from "./distance-unit";
import { DismissButton, styles } from "./styles";
import { useDistanceBanner } from "./use-distance-banner";

/** Long enough to read two short lines twice, short enough to stay a notice. */
const AUTO_DISMISS_MS = 6000;

/** A small drop from the header, never a slide across the screen. */
const entering = FadeInUp.duration(220).withInitialValues({
  opacity: 0,
  transform: [{ translateY: -8 }],
});
const exiting = FadeOut.duration(160);

/**
 * A short notice that the nearest dogs are far because Pegada is new in this
 * city. It drops over the location header (the screen's own background, so it
 * never sits on a dog's photo), stays for a few seconds and goes away by
 * itself, or on a tap. Once gone it stays gone for the session: it is
 * context, not a task.
 *
 * Every number is the card's or the server's own; nothing here is estimated.
 * The distance comes in the device's unit, like Preferences and the card.
 * That a single card is past the radius is said on the card's own distance
 * chip instead, so this only speaks for the whole area.
 */
export const DistanceBanner = ({ top }: { top: number }) => {
  const { t, i18n } = useTranslation();
  const { theme } = useUnistyles();
  const banner = useDistanceBanner();
  const isShowing = banner !== null;

  useEffect(() => {
    if (!isShowing) return;

    const timeout = setTimeout(dismissDistanceBanner, AUTO_DISMISS_MS);
    return () => clearTimeout(timeout);
  }, [isShowing]);

  if (!banner) return null;

  const title = t("distanceBanner.nearestTitle", { city: banner.city });
  const body = t("distanceBanner.nearestBody", {
    distance: formatBannerDistance(banner.distanceKm, {
      locale: i18n.language,
      unit: getDeviceDistanceUnit(),
    }),
  });

  return (
    <Animated.View
      testID="distance-banner"
      entering={entering}
      exiting={exiting}
      pointerEvents="box-none"
      // Lifted into the space under the status bar: two lines are taller
      // than the location header, and centered on it the toast touched the
      // card below.
      style={[styles.container, { top: top - theme.spacing[2] }]}
    >
      <DismissButton
        testID="distance-banner-dismiss"
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${body}`}
        accessibilityHint={t("distanceBanner.dismiss")}
        onPress={dismissDistanceBanner}
        style={styles.toast}
      >
        <Logo width={18} height={22} fill={theme.colors.primary} />
        <View style={styles.copy}>
          <Text fontSize="xs" fontWeight="semibold" numberOfLines={2}>
            {title}
          </Text>
          <Text fontSize="xs" color="subtitle" numberOfLines={2}>
            {body}
          </Text>
        </View>
      </DismissButton>
    </Animated.View>
  );
};
