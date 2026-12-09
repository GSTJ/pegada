import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";
import { StyleSheet, useUnistyles } from "react-native-unistyles";

import Check from "@/assets/images/Check.svg";
import { Text } from "@/components/text";

/** What the user just unlocked, in the words the benefit list already uses. */
const UNLOCKED = [
  "plans.benefits.unlimitedLikes",
  "plans.benefits.rewind",
  "plans.benefits.priorityQueue",
  "plans.benefits.noAds",
] as const;

/**
 * Shown over the paywall for a beat after a purchase or restore lands, so the
 * screen does not just vanish. It covers the whole paywall, close button
 * included, and the screen closes itself when it is done.
 */
export const PurchaseSuccess: React.FC = () => {
  const { t } = useTranslation();
  const { theme } = useUnistyles();

  return (
    <View
      testID="upgrade-wall-purchase-success"
      style={styles.container}
      accessibilityViewIsModal
    >
      <Text fontSize="xxl" fontWeight="bold" style={styles.centered}>
        {t("plans.purchaseSuccess.title")}
      </Text>
      <Text
        color="subtitle"
        fontSize="md"
        fontWeight="semibold"
        style={styles.centered}
      >
        {t("plans.purchaseSuccess.subtitle")}
      </Text>
      <View style={styles.list}>
        {UNLOCKED.map((key) => (
          <View key={key} style={styles.row}>
            <Check color={theme.colors.primary} />
            <Text fontSize="md" fontWeight="semibold">
              {t(key)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create((theme) => ({
  container: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
    paddingTop: theme.spacing[6],
    paddingRight: theme.spacing[6],
    paddingBottom: theme.spacing[6],
    paddingLeft: theme.spacing[6],
    backgroundColor: theme.colors.background,
  },
  centered: {
    textAlign: "center",
  },
  list: {
    alignSelf: "stretch",
    gap: theme.spacing[3],
    marginTop: theme.spacing[4],
    paddingLeft: theme.spacing[8],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
  },
}));
