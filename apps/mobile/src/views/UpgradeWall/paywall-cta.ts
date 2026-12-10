import type { PlanCardProduct } from "@/views/UpgradeWall/components/PlanPackages/plan-card-model";

import { getTrialLength } from "@/views/UpgradeWall/components/PlanPackages/plan-card-model";

/**
 * How many free days the paywall may promise: only when the store says this
 * user can still claim the offer, the intro price is zero, and the length is
 * a clean number of days. Everything else sells the plan at its plain price,
 * because a trial we cannot back is worse than no trial.
 */
export const getTrialDays = (
  introPrice: PlanCardProduct["introPrice"],
  eligible: boolean,
): number | null => {
  if (!eligible) return null;

  const trial = getTrialLength(introPrice);

  return trial?.unit === "days" ? trial.count : null;
};

type CtaKey = "plans.upgradeWall.cta.continue" | "plans.upgradeWall.cta.trial";

type PriceLineKey =
  | "plans.upgradeWall.priceLine.cancelAnytime"
  | "plans.upgradeWall.priceLine.trial";

type PurchaseLabelsInput = {
  /** The amount the store will charge, exactly as the store formatted it. */
  price: string;
  /** The billing period as a suffix such as "/yr", or "" when unknown. */
  periodSuffix: string;
  /** Free days, or null when there is no trial to promise. */
  trialDays: number | null;
};

/**
 * The CTA and the price line that sits directly above it. With a trial the
 * price after the trial is part of the line (Apple requires it next to the
 * CTA); without one, the plain price and period are.
 */
export const getPurchaseLabels = ({
  periodSuffix,
  price,
  trialDays,
}: PurchaseLabelsInput) => {
  if (trialDays !== null) {
    return {
      cta: {
        key: "plans.upgradeWall.cta.trial" as CtaKey,
        params: { count: trialDays },
      },
      priceLine: {
        key: "plans.upgradeWall.priceLine.trial" as PriceLineKey,
        params: { count: trialDays, period: periodSuffix, price },
      },
    };
  }

  return {
    cta: {
      key: "plans.upgradeWall.cta.continue" as CtaKey,
      params: { period: periodSuffix, price },
    },
    priceLine: {
      key: "plans.upgradeWall.priceLine.cancelAnytime" as PriceLineKey,
      params: { period: periodSuffix, price },
    },
  };
};
