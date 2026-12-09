import type { PurchasesPackage } from "react-native-purchases";

import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";

import { Text } from "@/components/text";
import { Checkbox } from "@/views/UpgradeWall/components/Checkbox";
import {
  PercentText,
  PlanContainer,
  Price,
  styles as planPackagesStyles,
} from "@/views/UpgradeWall/components/PlanPackages/styles";

import {
  getPlanCardPricing,
  getTrialLabelKey,
  getTrialLength,
} from "./plan-card-model";

type PlanCardProps = {
  selected: boolean;
  /** Locks the card while a purchase is in flight. */
  disabled?: boolean;
  /**
   * Whether the user can still claim the intro offer, as the store reports it.
   * The trial badge only shows for an eligible user.
   */
  eligible?: boolean;
  onPress: () => void;
  planPackage: PurchasesPackage;
  /** Percent saved against paying as you go. Hidden when undefined. */
  savingPercent?: number;
};

export const PlanCard: React.FC<PlanCardProps> = ({
  selected,
  disabled,
  eligible = false,
  onPress,
  planPackage: pkg,
  savingPercent,
}) => {
  const { t } = useTranslation();
  const { product } = pkg;

  // Every amount is a string the store formatted (`priceString`,
  // `pricePerWeekString`, `pricePerMonthString`), so the card, the price line
  // under the list and the purchase sheet agree on currency symbol and decimal
  // format. Reformatting `product.price` locally would follow the device locale
  // instead of the storefront and they would disagree.
  const pricing = getPlanCardPricing(pkg.packageType, product);

  const trial = eligible ? getTrialLength(product.introPrice) : null;

  // The annual plan is the one we want picked: it gets the ribbon and a little
  // more room than the rest.
  const isBestValue = pkg.packageType === "ANNUAL";

  // Keyed off the package type, not the product id: on Google Play a
  // RevenueCat product identifier is `subscriptionId:basePlanId`, so matching
  // on the bare id sent every Android row to the raw store title. The product
  // ids stay as a fallback for offerings that arrive with a custom type.
  const translatedPlanName = (() => {
    switch (pkg.packageType) {
      case "ANNUAL":
        return t("plans.yearly");
      case "MONTHLY":
        return t("plans.monthly");
      case "WEEKLY":
        return t("plans.weekly");
    }

    switch (product.identifier) {
      case "premium_monthly":
        return t("plans.monthly");
      case "premium_yearly":
        return t("plans.yearly");
      default:
        return product.title;
    }
  })();

  planPackagesStyles.useVariants({ featured: isBestValue, selected });

  return (
    <PlanContainer
      testID={`upgrade-wall-plan-${product.identifier}`}
      onPress={onPress}
      disabled={disabled}
      style={planPackagesStyles.planContainer}
      accessible
    >
      <Checkbox selected={selected} />
      <View style={planPackagesStyles.flex}>
        <View style={planPackagesStyles.nameRow}>
          <Text fontSize="sm" fontWeight="semibold">
            {translatedPlanName}
          </Text>
          {trial ? (
            <View
              testID={`upgrade-wall-trial-${product.identifier}`}
              style={planPackagesStyles.trialBadge}
            >
              <Text fontSize="xs" fontWeight="semibold" color="primary">
                {t(getTrialLabelKey(trial), { count: trial.count })}
              </Text>
            </View>
          ) : null}
        </View>
        <Price
          color="subtitle"
          fontSize="md"
          fontWeight="semibold"
          style={planPackagesStyles.price}
        >
          {pricing.price}
          {pricing.suffix
            ? `/${t(pricing.suffix.key, pricing.suffix.params)}`
            : null}
        </Price>
        {pricing.breakdown ? (
          <Text color="subtitle" fontSize="xs">
            {pricing.breakdown.price}/
            {t(pricing.breakdown.suffix.key, pricing.breakdown.suffix.params)}
          </Text>
        ) : null}
      </View>
      {isBestValue || savingPercent ? (
        <View style={planPackagesStyles.badgeRow}>
          {isBestValue ? (
            <View style={planPackagesStyles.percentContainer}>
              <PercentText
                fontSize="sm"
                fontWeight="semibold"
                style={planPackagesStyles.percentText}
              >
                {t("plans.card.bestValue")}
              </PercentText>
            </View>
          ) : null}
          {savingPercent ? (
            <View style={planPackagesStyles.percentContainer}>
              <PercentText
                fontSize="sm"
                fontWeight="semibold"
                style={planPackagesStyles.percentText}
              >
                {t("plans.save", { percent: savingPercent })}
              </PercentText>
            </View>
          ) : null}
        </View>
      ) : null}
    </PlanContainer>
  );
};
