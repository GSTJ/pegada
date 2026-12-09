import type { PaywallExitReason } from "@pegada/shared/analytics/events";
import type { CustomerInfo, PurchasesPackage } from "react-native-purchases";

import { useCallback, useEffect, useRef, useState } from "react";
import * as React from "react";
import { Alert, Platform, ScrollView, View } from "react-native";

import { isDevice } from "expo-device";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUnistyles } from "react-native-unistyles";

import {
  Container as FooterContainer,
  styles as footerStyles,
} from "@/components/BottomAction/styles";
import { Button } from "@/components/Button";
import { api } from "@/contexts/trpc-provider";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";
import { haptics } from "@/services/haptics";
import { PaymentCacheKey, payments } from "@/services/payments";
import { hasActivePremium } from "@/services/payments/premium";
import { ComparisonTable } from "@/views/UpgradeWall/components/ComparisonTable";
import { LegalFooter } from "@/views/UpgradeWall/components/LegalFooter";
import PlanPackages from "@/views/UpgradeWall/components/PlanPackages";
import { PurchaseSuccess } from "@/views/UpgradeWall/components/PurchaseSuccess";
import { TrialTimeline } from "@/views/UpgradeWall/components/TrialTimeline";
import {
  getPackageProperties,
  getSecondsOnScreen,
  getUpgradeProperties,
  resolvePaywallTrigger,
} from "@/views/UpgradeWall/paywall-analytics";
import { getCopyKeys, getCopyOverride } from "@/views/UpgradeWall/paywall-copy";
import {
  getPurchaseLabels,
  getTrialDays,
} from "@/views/UpgradeWall/paywall-cta";
import { mapPurchaseError } from "@/views/UpgradeWall/purchase-error";
import { confirmPremium } from "@/views/UpgradeWall/use-confirm-premium";
import {
  getCachedIntroEligibility,
  useIntroEligibility,
} from "@/views/UpgradeWall/use-intro-eligibility";
import {
  getPeriodDetails,
  getPeriodLabelKey,
} from "@/views/UpgradeWall/components/PlanPackages/plan-card-model";

import {
  CancelAnytime,
  CloseButton,
  CloseIcon,
  GradientEffect,
  Header,
  HeroImage,
  styles,
  Subtitle,
  Title,
} from "./styles";

/**
 * The billing period as a suffix ("/yr"), for the price next to the CTA and in
 * the legal footer. Empty when the store did not describe the period cleanly,
 * so the price is shown without one rather than with a guess.
 */
const usePeriodSuffix = (pkg: PurchasesPackage | null | undefined) => {
  const { t } = useTranslation();

  const period = getPeriodDetails(pkg?.product.subscriptionPeriod);

  if (!period) return "";

  const { key, params } = getPeriodLabelKey(period);

  return `/${t(key, params)}`;
};

/** How long the success state holds the screen before it closes. */
const SUCCESS_OVERLAY_MS = 1500;

const UpgradeWall: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { theme } = useUnistyles();
  const router = useRouter();
  const { i18n, t } = useTranslation();

  // Every caller passes its own reason (see the three `router.push` sites), so
  // conversion can be read per entry point rather than as one blended number.
  // "other" covers a route opened by anything that forgot to say.
  const { trigger } = useLocalSearchParams();
  const paywallTrigger = resolvePaywallTrigger(trigger);

  useEffect(() => {
    analytics.track({
      event_type: "Paywall Viewed",
      event_properties: { trigger: paywallTrigger },
    });
  }, [paywallTrigger]);

  const [selectedOffering, setSelectedOffering] = useState<
    PurchasesPackage | null | undefined
  >();

  const mountedAt = useRef(Date.now());
  // Set once the paywall has been left, by a dismiss or by a purchase, so the
  // unmount that follows does not report the same exit twice.
  const hasExited = useRef(false);
  const latestOffering = useRef(selectedOffering);

  useEffect(() => {
    latestOffering.current = selectedOffering;
  }, [selectedOffering]);

  const trackDismissed = useCallback(
    (exitReason: PaywallExitReason = "system") => {
      if (hasExited.current) return;
      hasExited.current = true;

      analytics.track({
        event_type: "Paywall Dismissed",
        event_properties: {
          exit_reason: exitReason,
          selected_package: latestOffering.current?.product.identifier ?? null,
          seconds_on_screen: getSecondsOnScreen(mountedAt.current, Date.now()),
          trigger: paywallTrigger,
        },
      });
    },
    [paywallTrigger],
  );

  // Leaving without buying by any other route (swipe down, hardware back)
  // counts as a dismiss too.
  useEffect(() => () => trackDismissed("system"), [trackDismissed]);

  // Fires for the user's own toggles only. The first selection is the
  // preselected plan, which is not a choice anybody made.
  const selectPackage = (pkg: PurchasesPackage) => {
    if (selectedOffering && selectedOffering.identifier !== pkg.identifier) {
      analytics.track({
        event_type: "Plan Selected",
        event_properties: {
          package: pkg.product.identifier,
          period: getPackageProperties(pkg).period,
          trigger: paywallTrigger,
        },
      });
    }

    setSelectedOffering(pkg);
  };

  const isTrialEligible = useIntroEligibility(selectedOffering);
  const periodSuffix = usePeriodSuffix(selectedOffering);

  // `trial: true` on an Upgrade event means a trial was promised, which takes
  // both a zero-priced intro offer and a store that says this user can claim
  // it. The product's price list alone would say true for someone who already
  // used theirs.
  const upgradeProperties = (pkg: PurchasesPackage | null | undefined) => {
    const properties = upgradeProperties(pkg);

    return pkg
      ? {
          ...properties,
          trial:
            properties.trial === true &&
            getCachedIntroEligibility(pkg.product.identifier),
        }
      : properties;
  };

  // The success overlay holds the screen for a beat, then closes it.
  const [showSuccess, setShowSuccess] = useState(false);

  useEffect(() => {
    if (!showSuccess) return;

    const timer = setTimeout(() => {
      router.back();
    }, SUCCESS_OVERLAY_MS);

    return () => clearTimeout(timer);
  }, [router, showSuccess]);

  // Runs for a purchase and for an already-owned product that restored into
  // an active entitlement. Not awaited on purpose: the overlay and the close
  // must not wait on the server catching up.
  const completeUpgrade = (
    customerInfo: CustomerInfo | null | undefined,
    source: "purchase" | "restore",
  ) => {
    hasExited.current = true;
    haptics.success();

    analytics.track({
      event_type: "Upgrade",
      event_properties: {
        ...upgradeProperties(latestOffering.current),
        type: "success",
        // Says whether the money was real. A sandbox receipt and the grant
        // the Maestro flows hand themselves both land here otherwise
        // indistinguishable from an App Store charge, and only the charge
        // produces a RevenueCat webhook event on the server.
        ...payments.describePurchase(customerInfo),
      },
    });

    confirmPremium(source).catch(sendError);
    setShowSuccess(true);
  };

  const purchasePackage = useMutation({
    mutationFn: payments.purchasePackage,
    onMutate: () => {
      analytics.track({
        event_type: "Upgrade",
        event_properties: {
          ...upgradeProperties(selectedOffering),
          type: "start",
        },
      });
    },
    onSuccess: (result) => {
      completeUpgrade(result?.customerInfo, "purchase");
    },
    onError: async (e, pkg) => {
      const kind = mapPurchaseError(e);
      const properties = upgradeProperties(pkg);

      if (kind === "cancelled") {
        return analytics.track({
          event_type: "Upgrade",
          event_properties: { ...properties, type: "cancel" },
        });
      }

      // Not a failure: the store is waiting on an approver or a second factor.
      // Premium arrives through the webhook when the payment goes through.
      if (kind === "pending") {
        analytics.track({
          event_type: "Upgrade",
          event_properties: { ...properties, type: "pending" },
        });

        return Alert.alert(
          t("plans.purchaseErrors.pendingTitle"),
          t("plans.purchaseErrors.pendingMessage"),
        );
      }

      // They already own it (another account on this device, a reinstall).
      // Restoring is the fix, and it only counts if premium comes back active.
      if (kind === "already_owned") {
        try {
          const customerInfo = await payments.restorePurchases();

          if (hasActivePremium(customerInfo)) {
            return completeUpgrade(customerInfo, "restore");
          }
        } catch (restoreError) {
          sendError(restoreError);
        }
      }

      sendError(e);

      // If it's a simulator, an error is expected
      if (!isDevice) return;

      haptics.error();

      analytics.track({
        event_type: "Upgrade",
        event_properties: { ...properties, type: "error" },
      });

      if (kind === "network") {
        return Alert.alert(
          t("plans.purchaseErrors.networkTitle"),
          t("plans.purchaseErrors.networkMessage"),
          [
            { style: "cancel", text: t("plans.purchaseErrors.cancel") },
            {
              onPress: () => purchasePackage.mutate(pkg),
              text: t("plans.purchaseErrors.retry"),
            },
          ],
        );
      }

      if (kind === "not_allowed") {
        return Alert.alert(
          t("plans.purchaseErrors.notAllowedTitle"),
          t("plans.purchaseErrors.notAllowedMessage"),
        );
      }

      Alert.alert(t("common.somethingWrong"), t("common.tryAgainLater"));
    },
  });

  // Plans, Restore and Close all stand still while the store sheet is up and
  // while the success overlay shows. Closing mid-purchase would unmount the
  // screen and the success path would never run.
  const locked = purchasePackage.isPending || showSuccess;

  const [footerHeight, setFooterHeight] = useState(0);

  const { data: myDog } = api.myDog.get.useQuery(undefined, {
    refetchOnMount: false,
  });
  // Shares its cache entry with the plan list's own offerings query.
  const { data: offering } = useQuery({
    queryFn: payments.getOfferings,
    queryKey: [PaymentCacheKey.Offerings],
    refetchOnMount: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const copyKeys = getCopyKeys(paywallTrigger);
  const copyParams = { name: myDog?.name ?? t("plans.upgradeWall.yourDog") };
  const copyOverride = getCopyOverride(
    offering?.metadata,
    paywallTrigger,
    i18n.language,
  );
  const headline = copyOverride.headline ?? t(copyKeys.headline, copyParams);
  const subtitle = copyOverride.subtitle ?? t(copyKeys.subtitle, copyParams);

  const product = selectedOffering?.product;
  const trialDays = product
    ? getTrialDays(product.introPrice, isTrialEligible)
    : null;
  const labels = product
    ? getPurchaseLabels({
        periodSuffix,
        price: product.priceString,
        trialDays,
      })
    : null;

  const paddingTop =
    Platform.OS === "ios" ? theme.spacing[2] : insets.top + theme.spacing[2];
  const headerHeight = 40 + paddingTop;

  return (
    <View testID="upgrade-wall-screen" style={styles.container}>
      <Stack.Screen options={{ gestureEnabled: !locked }} />
      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          gap: theme.spacing[5],
          paddingBottom: footerHeight + theme.spacing[4],
          paddingTop: theme.spacing[3] + headerHeight,
        }}
      >
        <HeroImage
          style={styles.heroImage}
          source={
            theme.dark
              ? require("@/views/UpgradeWall/assets/background-dark.webp")
              : require("@/views/UpgradeWall/assets/background-light.webp")
          }
        />
        <View>
          <Title
            testID="upgrade-wall-headline"
            style={styles.title}
            fontSize="xl"
            fontWeight="bold"
          >
            {headline}
          </Title>
          <Subtitle
            testID="upgrade-wall-subtitle"
            style={styles.subtitle}
            fontWeight="semibold"
          >
            {subtitle}
          </Subtitle>
        </View>

        <ComparisonTable trigger={paywallTrigger} />

        <PlanPackages
          disabled={locked}
          selectedPackage={selectedOffering}
          setSelectedPackage={selectPackage}
        />

        {product && trialDays !== null ? (
          <TrialTimeline price={product.priceString} trialDays={trialDays} />
        ) : null}
      </ScrollView>

      <Header
        intensity={100}
        style={[
          styles.header,
          {
            height: headerHeight,
            paddingTop,
          },
        ]}
      >
        <CloseButton
          testID="upgrade-wall-close"
          disabled={locked}
          // Generous hitSlop — the visible target is 32x32 (theme.spacing[8])
          // which is below Apple's 44pt minimum; Maestro's tap-by-id resolves
          // to the *center* of the view, but human taps (and validator
          // coord-based fallbacks) frequently miss when the target sits
          // flush against the screen corner. Expanding the touch area to
          // ~64x64 covers safe-area + finger drift without changing layout.
          hitSlop={{ top: 16, bottom: 16, left: 16, right: 16 }}
          onPress={() => {
            trackDismissed("close_button");
            router.back();
          }}
        >
          <CloseIcon />
        </CloseButton>
      </Header>

      <GradientEffect style={styles.gradientEffect} />

      <FooterContainer
        onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
        style={[
          footerStyles.container,
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, theme.spacing[3]) },
        ]}
      >
        {labels ? (
          <CancelAnytime
            testID="upgrade-wall-price-line"
            style={styles.cancelAnytime}
            color="subtitle"
            fontSize="sm"
            fontWeight="semibold"
          >
            {t(labels.priceLine.key, labels.priceLine.params)}
          </CancelAnytime>
        ) : null}
        <Button
          testID="upgrade-wall-purchase-cta"
          onPress={() => {
            if (selectedOffering) purchasePackage.mutate(selectedOffering);
          }}
          disabled={!selectedOffering || locked}
          // Only a purchase in flight spins. With no plans (still loading, or
          // the load failed) the button is disabled instead of spinning forever.
          loading={purchasePackage.isPending}
        >
          {labels
            ? t(labels.cta.key, labels.cta.params)
            : t("plans.upgradeWall.cta.fallback")}
        </Button>
        <LegalFooter
          disabled={locked}
          onRestored={() => {
            hasExited.current = true;
          }}
          periodSuffix={periodSuffix}
          price={product?.priceString ?? null}
          trial={trialDays !== null}
        />
      </FooterContainer>

      {showSuccess ? <PurchaseSuccess /> : null}
    </View>
  );
};

export default UpgradeWall;
