import type { PurchasesPackage } from "react-native-purchases";

import { Suspense, useEffect, useState } from "react";
import * as React from "react";
import { ActivityIndicator, View } from "react-native";

import { QueryErrorResetBoundary } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { PressableArea } from "@/components/pressable-area";
import { Text } from "@/components/text";
import { useOfferings } from "@/hooks/use-payments";
import { styles as planPackagesStyles } from "@/views/UpgradeWall/components/PlanPackages/styles";

import { OfferingsErrorBoundary } from "./offerings-error-boundary";
import { useIntroEligibilityMap } from "@/views/UpgradeWall/use-intro-eligibility";

import { PlanCard } from "./plan-card";
import { getYearlySavingPercent } from "./saving-percent";
import { partitionPlanPackages, sortPlanPackages } from "./sort-packages";

type OfferingsProps = {
  /** Locks the cards while a purchase is in flight. */
  disabled?: boolean;
  selectedPackage: PurchasesPackage | null | undefined;
  setSelectedPackage: (pkg: PurchasesPackage) => void;
};

const PlanList: React.FC<OfferingsProps> = ({
  disabled,
  selectedPackage,
  setSelectedPackage,
}) => {
  const { data: offeringsData } = useOfferings();
  const { t } = useTranslation();
  const [showMorePlans, setShowMorePlans] = useState(false);

  const packageList = offeringsData
    ? sortPlanPackages(offeringsData.availablePackages)
    : [];

  const annualPackage =
    offeringsData?.annual ??
    packageList.find((pkg) => pkg.packageType === "ANNUAL");

  const monthlyPackage =
    offeringsData?.monthly ??
    packageList.find((pkg) => pkg.packageType === "MONTHLY");

  const weeklyPackage =
    offeringsData?.weekly ??
    packageList.find((pkg) => pkg.packageType === "WEEKLY");

  // Yearly first: preselect the annual package when the offering has one, and
  // otherwise fall back to the first row in the list.
  // Both are stable references from the offerings query, so the effect below
  // does not re-run on every render even though `packageList` is rebuilt.
  const defaultPackage = annualPackage ?? packageList[0];

  useEffect(() => {
    if (defaultPackage && !selectedPackage) {
      setSelectedPackage(defaultPackage);
    }
  }, [defaultPackage, selectedPackage, setSelectedPackage]);

  // What a year of paying as you go would cost against the yearly price.
  const yearlySavingPercent = getYearlySavingPercent({
    monthlyPrice: monthlyPackage?.product.price,
    weeklyPrice: weeklyPackage?.product.price,
    yearlyPrice: annualPackage?.product.price,
  });

  // The trial badge on a card is a promise, so it only shows for a user the
  // store says can still claim it.
  const introEligibility = useIntroEligibilityMap(packageList);

  // Weekly (and lifetime or custom packages) wait behind "More plans" when
  // there is a yearly or monthly plan to lead with. A plan that is already
  // selected is never left hidden, or the CTA would buy something off screen.
  const { more, primary } = partitionPlanPackages(packageList);
  const selectedIsHidden = more.some(
    (pkg) => pkg.identifier === selectedPackage?.identifier,
  );
  const moreIsOpen = showMorePlans || selectedIsHidden;
  const visiblePackages = moreIsOpen ? [...primary, ...more] : primary;

  return (
    <View style={planPackagesStyles.container}>
      {visiblePackages.map((planPackage) => (
        <PlanCard
          key={planPackage.identifier}
          selected={selectedPackage?.identifier === planPackage.identifier}
          disabled={disabled}
          onPress={() => setSelectedPackage(planPackage)}
          planPackage={planPackage}
          eligible={introEligibility[planPackage.product.identifier] === true}
          savingPercent={
            planPackage.identifier === annualPackage?.identifier
              ? yearlySavingPercent
              : undefined
          }
        />
      ))}
      {more.length > 0 && !moreIsOpen ? (
        <PressableArea
          testID="upgrade-wall-more-plans"
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => setShowMorePlans(true)}
          style={planPackagesStyles.moreToggle}
        >
          <Text color="primary" fontSize="sm" fontWeight="semibold">
            {t("plans.card.morePlans")}
          </Text>
        </PressableArea>
      ) : null}
    </View>
  );
};

/**
 * `useOfferings` suspends and throws, so the list sits behind its own
 * Suspense and error boundary. A failed fetch (no current offering, a store
 * error, a timeout) lands on a retry state with the close button still usable.
 */
const PlanPackages: React.FC<OfferingsProps> = (props) => (
  <QueryErrorResetBoundary>
    {({ reset }) => (
      <OfferingsErrorBoundary onReset={reset}>
        <Suspense fallback={<ActivityIndicator />}>
          <PlanList {...props} />
        </Suspense>
      </OfferingsErrorBoundary>
    )}
  </QueryErrorResetBoundary>
);

export default PlanPackages;
