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

  // The annual plan is the one we want picked, so it gets the one ribbon: the
  // saving when there is one to state, "Best value" otherwise.
  const isBestValue = pkg.packageType === "ANNUAL";
  const ribbon = (() => {
    if (savingPercent) return t("plans.save", { percent: savingPercent });
    if (isBestValue) return t("plans.card.bestValue");
    return null;
  })();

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

  planPackagesStyles.useVariants({ selected });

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
        {/* The billed amount leads and is the boldest price on the card; the
            per-week breakdown follows it on the same line, lighter, the way
            main quoted its plans. */}
        <Price
          color="subtitle"
          fontSize="md"
          fontWeight="bold"
          style={planPackagesStyles.price}
        >
          {pricing.price}
          {pricing.suffix
            ? `/${t(pricing.suffix.key, pricing.suffix.params)}`
            : null}
          {pricing.breakdown ? (
            <Text color="subtitle" fontSize="md" fontWeight="regular">
              {` (${pricing.breakdown.price}/${t(
                pricing.breakdown.suffix.key,
                pricing.breakdown.suffix.params,
              )})`}
            </Text>
          ) : null}
        </Price>
      </View>
      {ribbon ? (
        <View style={planPackagesStyles.badgeRow}>
          <View style={planPackagesStyles.percentContainer}>
            <PercentText
              fontSize="sm"
              fontWeight="semibold"
              style={planPackagesStyles.percentText}
            >
              {ribbon}
            </PercentText>
          </View>
        </View>
      ) : null}
    </PlanContainer>
  );
};
