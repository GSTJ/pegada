import type { BenefitCell } from "./comparison-model";

import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";
import { StyleSheet, useUnistyles } from "react-native-unistyles";

import Check from "@/assets/images/Check.svg";
import { Text } from "@/components/text";

import { getComparisonRows } from "./comparison-model";

type ComparisonTableProps = {
  /** Marks the row that matches why the paywall opened. */
  trigger: string;
};

const Cell: React.FC<{ cell: BenefitCell; premium?: boolean }> = ({
  cell,
  premium,
}) => {
  const { t } = useTranslation();
  const { theme } = useUnistyles();

  switch (cell.kind) {
    case "included":
      return <Check color={theme.colors.primary} />;
    case "none":
      return (
        <Text color="placeholder" fontSize="md" fontWeight="semibold">
          –
        </Text>
      );
    case "limit":
      return (
        <Text color="subtitle" fontSize="sm" fontWeight="semibold">
          {cell.value}
        </Text>
      );
    case "unlimited":
      return (
        <Text
          color={premium ? "primary" : "subtitle"}
          fontSize="sm"
          fontWeight="bold"
        >
          {t("plans.comparison.unlimited")}
        </Text>
      );
  }
};

const ComparisonRow: React.FC<{
  row: ReturnType<typeof getComparisonRows>[number];
}> = ({ row }) => {
  const { t } = useTranslation();

  return (
    <View
      testID={`upgrade-wall-comparison-${row.id}`}
      style={[styles.row, styles.dataRow]}
    >
      <Text
        fontSize="sm"
        fontWeight={row.highlighted ? "bold" : "medium"}
        style={styles.label}
      >
        {t(row.labelKey)}
      </Text>
      <View style={styles.column}>
        <Cell cell={row.free} />
      </View>
      <View style={styles.column}>
        <Cell cell={row.premium} premium />
      </View>
    </View>
  );
};

/**
 * Free against Premium, one row per benefit, on a quiet card. The row for the
 * reason the paywall opened leads the table in bold, so someone who just ran
 * out of likes reads the likes row first.
 */
export const ComparisonTable: React.FC<ComparisonTableProps> = ({
  trigger,
}) => {
  const { t } = useTranslation();
  const rows = [...getComparisonRows(trigger)].sort(
    (a, b) => Number(b.highlighted) - Number(a.highlighted),
  );

  return (
    <View testID="upgrade-wall-comparison" style={styles.container}>
      <View style={styles.row}>
        <View style={styles.label} />
        <Text
          color="subtitle"
          fontSize="xs"
          fontWeight="semibold"
          style={styles.column}
        >
          {t("plans.FREE")}
        </Text>
        <Text
          color="primary"
          fontSize="xs"
          fontWeight="bold"
          style={styles.column}
        >
          {t("plans.PREMIUM")}
        </Text>
      </View>
      {rows.map((row) => (
        <ComparisonRow key={row.id} row={row} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create((theme) => ({
  container: {
    paddingTop: theme.spacing[1],
    paddingBottom: theme.spacing[1],
    borderTopLeftRadius: theme.radii.md,
    borderTopRightRadius: theme.radii.md,
    borderBottomRightRadius: theme.radii.md,
    borderBottomLeftRadius: theme.radii.md,
    backgroundColor: theme.colors.card,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingTop: theme.spacing[2],
    paddingRight: theme.spacing[2],
    paddingBottom: theme.spacing[2],
    paddingLeft: theme.spacing[4],
  },
  dataRow: {
    borderTopWidth: theme.stroke.sm,
    borderTopColor: theme.colors.border,
  },
  label: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
  },
  column: {
    width: 76,
    alignItems: "center",
    textAlign: "center",
  },
}));
