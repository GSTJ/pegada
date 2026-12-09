import { Linking, Platform, View } from "react-native";

import Constants from "expo-constants";
import { useRouter } from "expo-router";

import { useTranslation } from "react-i18next";
import {
  StyleSheet,
  withUnistyles,
  useUnistyles,
} from "react-native-unistyles";

import Premium from "@/assets/images/Badge.svg";
import Loading from "@/components/loading";
import { useCustomerInfo, useCustomerPlan } from "@/hooks/use-payments";
import { UserPlan } from "@/services/payments";
import { SceneName } from "@/types/scene-name";

import { Config } from "./Config";
import { getPlanStatus, hasDate } from "./plan-status";

/** Where the platform lets someone cancel or change a subscription. */
const getPlatformSubscriptionsUrl = () =>
  Platform.OS === "android"
    ? `https://play.google.com/store/account/subscriptions?package=${Constants.expoConfig?.android?.package}`
    : "https://apps.apple.com/account/subscriptions";

export const CurrentPlanConfig = () => {
  const plan = useCustomerPlan();
  const customerInfo = useCustomerInfo();
  const { t, i18n } = useTranslation();

  const router = useRouter();
  const { theme } = useUnistyles();

  const userPlan = plan.data?.userPlan;

  const status = getPlanStatus(
    plan.data ?? {},
    i18n.resolvedLanguage ?? i18n.language,
  );

  // RevenueCat's own link first: it opens the right store page for how this
  // subscription was bought (App Store, Play, or a web checkout).
  const openManageSubscription = () =>
    Linking.openURL(
      customerInfo.data?.managementURL ?? getPlatformSubscriptionsUrl(),
    );

  const handlePress = () => {
    if (plan.isError) {
      return plan.refetch();
    }

    if (userPlan === UserPlan.Free) {
      return router.push({
        pathname: SceneName.UpgradeWall,
        params: { trigger: "profile_plan" },
      });
    }

    // Premium has nothing to do on this row: the row under it, "Manage
    // subscription", is the one that opens the store page.
    return undefined;
  };

  // testID disambiguates the upgrade CTA vs the plan summary shown to a
  // premium user, so Maestro can assert on the pre/post-purchase state.
  const testID =
    userPlan === UserPlan.Premium
      ? "profile-current-plan-premium"
      : "profile-current-plan-upgrade";

  const isFree = userPlan === UserPlan.Free;

  // A premium row is a summary, not an action. It has no handler and no arrow,
  // so it cannot open the same store page as the "Manage subscription" row.
  const isActionable = userPlan !== UserPlan.Premium;

  return (
    <>
      <Config.Root
        testID={testID}
        disabled={plan.isLoading || !isActionable}
        onPress={isActionable ? handlePress : undefined}
      >
        <Premium width={22} height={22} fill={theme.colors.text} />
        <Config.Container>
          <Config.Title>{t("profile.plan.currentPlan")}</Config.Title>
          {plan.isLoading ? (
            <View style={styles.planLoading}>
              <StyledLoading inverse style={styles.styledLoading} />
            </View>
          ) : null}
          {/* Free reads like every other row: one line under the title, with
              the offer as a small pink aside instead of a tinted card. */}
          {isFree ? (
            <Config.Description testID="profile-plan-benefit" numberOfLines={1}>
              {t(`plans.${userPlan}`)}
              <Config.Description color="primary" fontWeight="semibold">
                {` · ${t("profile.plan.upgradeToPremium")}`}
              </Config.Description>
            </Config.Description>
          ) : null}
          {userPlan && !isFree ? (
            <Config.Description>{t(`plans.${userPlan}`)}</Config.Description>
          ) : null}
          {hasDate(status) ? (
            <Config.Description testID="profile-plan-status">
              {t(`profile.plan.${status.kind}`, { date: status.date })}
            </Config.Description>
          ) : null}
          {plan.isError ? (
            <Config.Description color="destructive">
              {t("profile.plan.errorLoading")}
            </Config.Description>
          ) : null}
        </Config.Container>
        {plan.isError ? (
          <Config.Description style={{ transform: [{ translateY: -2 }] }}>
            {t("profile.plan.clickToRetry")}
          </Config.Description>
        ) : null}
        {isActionable ? <Config.Arrow /> : null}
      </Config.Root>
      {userPlan === UserPlan.Premium ? (
        <Config.Root
          testID="profile-manage-subscription"
          onPress={openManageSubscription}
        >
          <Config.IconSlot />
          <Config.Container>
            <Config.Title>{t("profile.plan.manageSubscription")}</Config.Title>
          </Config.Container>
          <Config.Arrow />
        </Config.Root>
      ) : null}
    </>
  );
};

const styles = StyleSheet.create(() => ({
  planLoading: {
    width: 18,
    height: 18,
    transform: [{ translateX: -12 }, { translateY: 2 }],
  },
  styledLoading: {
    height: 12,
  },
}));

const StyledLoading = withUnistyles(Loading);
