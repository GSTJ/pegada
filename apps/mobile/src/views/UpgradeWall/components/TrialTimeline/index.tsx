import type { TrialStep } from "./trial-steps";
import type { TFunction } from "i18next";

import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";

import { Text } from "@/components/text";

import { getTrialSteps } from "./trial-steps";

type TrialTimelineProps = {
  /** What the store charges when the trial ends, formatted by the store. */
  price: string;
  trialDays: number;
};

const stepLabel = (t: TFunction, { day, key }: TrialStep, price: string) => {
  switch (key) {
    case "today":
      return t("plans.trialTimeline.today");
    case "reminder":
      return t("plans.trialTimeline.reminder", { day });
    case "charged":
      return t("plans.trialTimeline.charged", { day, price });
  }
};

/**
 * Today, the reminder, the charge. It only renders for a user the store says
 * can claim the trial, so the dates and the amount are a promise we can keep.
 */
export const TrialTimeline: React.FC<TrialTimelineProps> = ({
  price,
  trialDays,
}) => {
  const { t } = useTranslation();
  const steps = getTrialSteps(trialDays);

  return (
    <View testID="upgrade-wall-trial-timeline" style={styles.container}>
      {steps.map((step, index) => (
        <View key={step.key} style={styles.step}>
          <View style={styles.rail}>
            <View style={styles.dot} />
            {index < steps.length - 1 ? <View style={styles.line} /> : null}
          </View>
          <Text
            fontSize="sm"
            fontWeight={step.key === "today" ? "semibold" : "medium"}
            style={styles.text}
          >
            {stepLabel(t, step, price)}
          </Text>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create((theme) => ({
  container: {
    paddingLeft: theme.spacing[3],
  },
  step: {
    flexDirection: "row",
    gap: theme.spacing[3],
    minHeight: theme.spacing[8],
  },
  rail: {
    alignItems: "center",
    width: theme.spacing[3],
  },
  dot: {
    width: theme.spacing[3],
    height: theme.spacing[3],
    marginTop: theme.spacing[1],
    borderTopLeftRadius: theme.radii.round,
    borderTopRightRadius: theme.radii.round,
    borderBottomRightRadius: theme.radii.round,
    borderBottomLeftRadius: theme.radii.round,
    backgroundColor: theme.colors.primary,
  },
  line: {
    flexGrow: 1,
    width: 2,
    backgroundColor: theme.colors.border,
  },
  text: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
  },
}));
