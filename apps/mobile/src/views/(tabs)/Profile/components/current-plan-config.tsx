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
import { getPlanStatus } from "./plan-status";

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
        style={isFree ? styles.highlightedRow : undefined}
      >
        <Premium width={22} height={22} fill={theme.colors.text} />
        <Config.Container>
          <Config.Title>{t("profile.plan.currentPlan")}</Config.Title>
          {plan.isLoading ? (
            <View style={styles.planLoading}>
              <StyledLoading inverse style={styles.styledLoading} />
            </View>
          ) : null}
          {userPlan ? (
            <Config.Description>{t(`plans.${userPlan}`)}</Config.Description>
          ) : null}
          {isFree ? (
            <Config.Description testID="profile-plan-benefit">
              {t("profile.plan.freeBenefit")}
            </Config.Description>
          ) : null}
          {status.kind === "renews" ||
          status.kind === "ends" ||
          status.kind === "trialEnds" ? (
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
        {plan.isLoading ? null : (
          <Config.Description
            color={isFree ? "primary" : undefined}
            fontWeight={isFree ? "semibold" : undefined}
            style={{ transform: [{ translateY: -2 }] }}
          >
            {isFree && t("profile.plan.upgradeToPremium")}
            {plan.isError ? t("profile.plan.clickToRetry") : null}
          </Config.Description>
        )}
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

const styles = StyleSheet.create((theme) => ({
  // The one row that asks for something: a tinted card, so the upgrade reads
  // as an offer rather than as one more setting.
  highlightedRow: {
    marginTop: theme.spacing[1],
    marginRight: theme.spacing[3],
    marginBottom: theme.spacing[1],
    marginLeft: theme.spacing[3],
    borderRadius: theme.radii.md,
    backgroundColor: theme.colors.secondary,
  },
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
