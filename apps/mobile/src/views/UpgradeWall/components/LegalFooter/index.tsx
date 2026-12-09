import * as React from "react";
import { Platform, View } from "react-native";

import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";

import { PressableArea } from "@/components/pressable-area";
import { Text } from "@/components/text";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";
import { openWebBrowser } from "@/services/open-web-browser";
import RestorePurchases from "@/views/UpgradeWall/components/RestorePurchases";

type LegalFooterProps = {
  /** Locks Restore while a purchase is in flight. */
  disabled?: boolean;
  onRestored?: () => void;
  /** Passed to Restore: lets the paywall lock itself while a restore runs. */
  onPendingChange?: (pending: boolean) => void;
  /** The billing period as a suffix such as "/yr", or "" when unknown. */
  periodSuffix: string;
  /** The renewal price, formatted by the store. Empty while no plan is picked. */
  price: string | null;
  /** Whether the plan starts with a free trial, which changes the sentence. */
  trial: boolean;
};

/**
 * What App Review 3.1.2 asks to sit next to the purchase button: that the
 * subscription renews on its own, for how much, how to cancel it, and where
 * the Terms and Privacy Policy are. Restore lives here too.
 */
export const LegalFooter: React.FC<LegalFooterProps> = ({
  disabled,
  onPendingChange,
  onRestored,
  periodSuffix,
  price,
  trial,
}) => {
  const { t } = useTranslation();
  const isIos = Platform.OS === "ios";

  const renewal = (() => {
    if (price === null) return null;

    const params = { period: periodSuffix, price };

    if (trial) {
      return isIos
        ? t("plans.legal.autoRenewTrialApple", params)
        : t("plans.legal.autoRenewTrialGoogle", params);
    }

    return isIos
      ? t("plans.legal.autoRenewApple", params)
      : t("plans.legal.autoRenewGoogle", params);
  })();

  return (
    <View testID="upgrade-wall-legal" style={styles.container}>
      {renewal ? (
        <Text
          testID="upgrade-wall-auto-renew"
          color="subtitle"
          fontSize="xxs"
          style={styles.centered}
        >
          {renewal}
        </Text>
      ) : null}
      <View style={styles.links}>
        <PressableArea
          testID="upgrade-wall-terms"
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => {
            analytics.track({ event_type: "Open Terms Of Use" });
            openWebBrowser(t("links.termsOfUse")).catch(sendError);
          }}
        >
          <Text color="subtitle" fontSize="xs" style={styles.link}>
            {t("plans.legal.terms")}
          </Text>
        </PressableArea>
        <PressableArea
          testID="upgrade-wall-privacy"
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => {
            analytics.track({ event_type: "Open Privacy Policy" });
            openWebBrowser(t("links.privacyPolicy")).catch(sendError);
          }}
        >
          <Text color="subtitle" fontSize="xs" style={styles.link}>
            {t("plans.legal.privacy")}
          </Text>
        </PressableArea>
        <RestorePurchases
          disabled={disabled}
          onPendingChange={onPendingChange}
          onRestored={onRestored}
          variant="footer"
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create((theme) => ({
  container: {
    gap: theme.spacing[1.5],
  },
  centered: {
    textAlign: "center",
  },
  links: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    // Wraps instead of overflowing: the pt-BR labels do not fit one row on an
    // SE-width screen.
    flexWrap: "wrap",
    columnGap: theme.spacing[4],
    rowGap: theme.spacing[2],
  },
  link: {
    textDecorationLine: "underline",
  },
}));
