import type { CustomerInfo } from "react-native-purchases";

import * as React from "react";
import { useEffect } from "react";
import { ActivityIndicator, Alert } from "react-native";

import { isDevice } from "expo-device";
import { router } from "expo-router";

import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { StyleSheet, useUnistyles } from "react-native-unistyles";

import { PressableArea } from "@/components/pressable-area";
import { Text } from "@/components/text";
import { usePremiumActivation } from "@/hooks/use-premium-activation";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";
import { payments } from "@/services/payments";
import { describeRestoreResult } from "@/views/UpgradeWall/components/RestorePurchases/restore-result";
import { isReceiptInUseError } from "@/views/UpgradeWall/purchase-error";

type RestorePurchasesProps = {
  /** Locks the link while a purchase is in flight. */
  disabled?: boolean;
  /**
   * Called when a restore brought Premium back, before the screen closes, so
   * the paywall can mark itself as exited and not report a dismissal for it.
   */
  onRestored?: () => void;
  /**
   * Reports whether a restore is running, so the paywall can lock Close and the
   * buy button while it does. A restore that closes the screen under a live
   * purchase would be worse than a stuck button.
   */
  onPendingChange?: (pending: boolean) => void;
  /** `header` is the compact link, `footer` the quiet one in the legal footer. */
  variant?: "footer" | "header";
};

const RestorePurchases: React.FC<RestorePurchasesProps> = ({
  disabled,
  onPendingChange,
  onRestored,
  variant = "header",
}) => {
  const { t } = useTranslation();
  const { theme } = useUnistyles();
  const { activate } = usePremiumActivation();

  const restore = useMutation<CustomerInfo | null>({
    mutationFn: payments.restorePurchases,
    onMutate: () => {
      analytics.track({ event_type: "RestorePurchases" });
    },
    onError: (err) => {
      // The receipt belongs to another Pegada account. Retrying never helps,
      // so say what is actually going on.
      if (isReceiptInUseError(err)) {
        Alert.alert(
          t("plans.restorePurchases.otherAccountTitle"),
          t("plans.restorePurchases.otherAccountMessage"),
        );

        return;
      }

      sendError(err);

      // If it's a simulator, an error is expected
      if (!isDevice) return;

      Alert.alert(
        t("common.somethingWrong"),
        t("plans.restorePurchases.errorMessage"),
      );
    },
    onSuccess: (customerInfo) => {
      if (describeRestoreResult(customerInfo) === "empty") {
        // Nothing to restore is an answer, not a failure: stay on the paywall
        // so the person can pick a plan instead of being bounced out.
        analytics.track({ event_type: "Restore Purchases Empty" });

        Alert.alert(
          t("plans.restorePurchases.emptyTitle"),
          t("plans.restorePurchases.emptyMessage"),
        );

        return;
      }

      onRestored?.();
      analytics.track({ event_type: "Restore Purchases Success" });
      activate("restore").catch(sendError);

      // Close once, whether the alert is confirmed or dismissed.
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        router.back();
      };

      Alert.alert(
        t("plans.restorePurchases.restoredTitle"),
        t("plans.restorePurchases.restoredMessage"),
        [{ onPress: close, text: t("common.ok") }],
        { cancelable: true, onDismiss: close },
      );
    },
  });

  const { isPending } = restore;

  useEffect(() => {
    onPendingChange?.(isPending);
  }, [isPending, onPendingChange]);

  // A restore cut short by the screen closing must not leave the paywall locked.
  useEffect(() => () => onPendingChange?.(false), [onPendingChange]);

  return (
    <PressableArea
      testID="upgrade-wall-restore"
      accessibilityRole="button"
      hitSlop={{
        bottom: 10,
        left: 10,
        right: 10,
        top: 10,
      }}
      disabled={disabled || restore.isPending}
      onPress={() => {
        restore.mutate();
      }}
    >
      {restore.isPending ? (
        <ActivityIndicator color={theme.colors.primary} />
      ) : (
        <Text
          color={variant === "footer" ? "subtitle" : "text"}
          fontWeight="medium"
          fontSize={variant === "footer" ? "xs" : "sm"}
          style={variant === "footer" ? styles.underlined : undefined}
        >
          {t("plans.restorePurchases.restore")}
        </Text>
      )}
    </PressableArea>
  );
};

const styles = StyleSheet.create({
  underlined: { textDecorationLine: "underline" },
});

export default RestorePurchases;
