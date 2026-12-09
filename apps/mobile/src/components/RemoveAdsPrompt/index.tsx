import * as React from "react";
import { useSyncExternalStore } from "react";

import { useRouter } from "expo-router";

import { useTranslation } from "react-i18next";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { StyleSheet } from "react-native-unistyles";

import { PressableArea } from "@/components/pressable-area";
import { Text } from "@/components/text";
import { analytics } from "@/services/analytics";
import { SceneName } from "@/types/scene-name";

import {
  getRemoveAdsPromptVisible,
  hideRemoveAdsPrompt,
  subscribeToRemoveAdsPrompt,
} from "./prompt-store";

/**
 * A small, dismissible-by-waiting link shown for a few seconds after an ad
 * closes. Never a modal: the user just sat through an ad, and the deck behind
 * this is where they are going.
 */
export const RemoveAdsPrompt: React.FC = () => {
  const { t } = useTranslation();
  const router = useRouter();

  const visible = useSyncExternalStore(
    subscribeToRemoveAdsPrompt,
    getRemoveAdsPromptVisible,
  );

  if (!visible) return null;

  const handlePress = () => {
    hideRemoveAdsPrompt();

    analytics.track({
      event_type: "Advertisement",
      event_properties: { action: "remove_ads_tapped", type: "Interstitial" },
    });

    router.push({
      pathname: SceneName.UpgradeWall,
      params: { trigger: "remove_ads" },
    });
  };

  return (
    <Animated.View
      entering={FadeInDown}
      exiting={FadeOutDown}
      pointerEvents="box-none"
      style={styles.wrapper}
    >
      <PressableArea
        testID="remove-ads-prompt"
        accessibilityRole="link"
        onPress={handlePress}
        style={styles.pill}
      >
        <Text fontSize="xs" fontWeight="semibold" style={styles.label}>
          {t("ads.removeAds")}
        </Text>
      </PressableArea>
    </Animated.View>
  );
};

const styles = StyleSheet.create((theme) => ({
  wrapper: {
    position: "absolute",
    right: 0,
    bottom: theme.spacing[24],
    left: 0,
    alignItems: "center",
  },
  pill: {
    paddingTop: theme.spacing[2],
    paddingRight: theme.spacing[4],
    paddingBottom: theme.spacing[2],
    paddingLeft: theme.spacing[4],
    borderRadius: theme.radii.round,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.card,
  },
  label: {
    textDecorationLine: "underline",
  },
}));
