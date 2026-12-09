import type { PurchasesPackage } from "react-native-purchases";

import { Suspense, useEffect } from "react";
import * as React from "react";
import { ActivityIndicator, View } from "react-native";

import { QueryErrorResetBoundary } from "@tanstack/react-query";

import { useOfferings } from "@/hooks/use-payments";
import { styles as planPackagesStyles } from "@/views/UpgradeWall/components/PlanPackages/styles";

import { OfferingsErrorBoundary } from "./offerings-error-boundary";
import { PlanCard } from "./plan-card";
import { getYearlySavingPercent } from "./saving-percent";
import { sortPlanPackages } from "./sort-packages";

type OfferingsProps = {
  selectedPackage: PurchasesPackage | null | undefined;
  setSelectedPackage: (pkg: PurchasesPackage) => void;
};

const PlanList: React.FC<OfferingsProps> = ({
  selectedPackage,
  setSelectedPackage,
}) => {
  const { data: offeringsData } = useOfferings();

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

  return (
    <View style={planPackagesStyles.container}>
      {packageList.map((planPackage) => (
        <PlanCard
          key={planPackage.identifier}
          selected={selectedPackage?.identifier === planPackage.identifier}
          onPress={() => setSelectedPackage(planPackage)}
          planPackage={planPackage}
          savingPercent={
            planPackage.identifier === annualPackage?.identifier
              ? yearlySavingPercent
              : undefined
          }
        />
      ))}
    </View>
  );
};

/**
 * `useOfferings` suspends and throws, so the list sits behind its own
 * Suspense and error boundary. A failed fetch (no current offering, a store
 * error, a timeout) lands on a retry state with the close button still usable.
 * TODO(PEG-03): track `Offerings Failed {reason}` from the fallback.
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
