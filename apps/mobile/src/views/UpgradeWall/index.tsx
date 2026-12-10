import type {
  PaywallExitReason,
  PaywallTrigger,
} from "@pegada/shared/analytics/events";
import type { CustomerInfo, PurchasesPackage } from "react-native-purchases";

import { useCallback, useEffect, useRef, useState } from "react";
import * as React from "react";
import { Alert, Platform, View } from "react-native";

import { isDevice } from "expo-device";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUnistyles } from "react-native-unistyles";

import {
  Container as FooterContainer,
  styles as footerStyles,
} from "@/components/BottomAction/styles";
import { Button } from "@/components/Button";
import { api } from "@/contexts/trpc-provider";
import { usePremiumActivation } from "@/hooks/use-premium-activation";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";
import { haptics } from "@/services/haptics";
import { PaymentCacheKey, payments } from "@/services/payments";
import { hasActivePremium } from "@/services/payments/premium";
import { queryClient } from "@/services/query-client";
import { ComparisonTable } from "@/views/UpgradeWall/components/ComparisonTable";
import { LegalFooter } from "@/views/UpgradeWall/components/LegalFooter";
import PlanPackages from "@/views/UpgradeWall/components/PlanPackages";
import {
  getPeriodDetails,
  getPeriodLabelKey,
} from "@/views/UpgradeWall/components/PlanPackages/plan-card-model";
import { PurchaseSuccess } from "@/views/UpgradeWall/components/PurchaseSuccess";
import { TrialTimeline } from "@/views/UpgradeWall/components/TrialTimeline";
import {
  getPackageProperties,
  getSecondsOnScreen,
  getUpgradeProperties,
  resolvePaywallTrigger,
} from "@/views/UpgradeWall/paywall-analytics";
import {
  getCopyKeys,
  getCopyOverride,
  interpolateCopy,
} from "@/views/UpgradeWall/paywall-copy";
import {
  getPurchaseLabels,
  getTrialDays,
} from "@/views/UpgradeWall/paywall-cta";
import {
  isReceiptInUseError,
  mapPurchaseError,
} from "@/views/UpgradeWall/purchase-error";
import { holdSuccessOverlay } from "@/views/UpgradeWall/success-hold";
import {
  getCachedIntroEligibility,
  useIntroEligibility,
} from "@/views/UpgradeWall/use-intro-eligibility";

import {
  CancelAnytime,
  CloseButton,
  CollapsedBarEdge,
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

/**
 * The headline and subtitle for this entry point: the translation, with the
 * dog's name filled in, unless the current RevenueCat offering carries its own
 * copy for the trigger (see `getCopyOverride`).
 */
const usePaywallCopy = (paywallTrigger: PaywallTrigger) => {
  const { i18n, t } = useTranslation();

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
  const headline =
    interpolateCopy(copyOverride.headline, copyParams) ??
    t(copyKeys.headline, copyParams);
  const subtitle =
    interpolateCopy(copyOverride.subtitle, copyParams) ??
    t(copyKeys.subtitle, copyParams);

  return { headline, subtitle };
};

/**
 * The scroll range over which the collapsed bar fades in: from the hero's
 * lower half to just before the headline would reach the close button.
 */
const COLLAPSE_FROM = 140;
const COLLAPSE_TO = 190;

const UpgradeWall: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { theme } = useUnistyles();
  const router = useRouter();
  const { t } = useTranslation();
  const { activate } = usePremiumActivation();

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
    const properties = getUpgradeProperties(pkg, paywallTrigger);

    return pkg
      ? {
          ...properties,
          trial:
            properties.trial === true &&
            getCachedIntroEligibility(pkg.product.identifier),
        }
      : properties;
  };

  // The success overlay holds the screen until the server's first answer is in
  // (never less than a beat, never more than ~3.5s), then closes it. The
  // activation behind it keeps polling after the screen is gone.
  const [showSuccess, setShowSuccess] = useState(false);
  const activationRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!showSuccess) return;

    let cancelled = false;
    const hold = holdSuccessOverlay(activationRef.current);

    hold.done
      .then(() => {
        if (!cancelled) router.back();
      })
      .catch(sendError);

    return () => {
      cancelled = true;
      hold.cancel();
    };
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

    if (source === "restore") {
      // A restore is not a sale. Counting it as `Upgrade success` would book
      // revenue that already exists, so it reads as a restore instead.
      analytics.track({ event_type: "Restore Purchases Success" });
    } else {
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
    }

    activationRef.current = activate(source).catch(sendError);
    setShowSuccess(true);
  };

  // The store charged but RevenueCat has no active entitlement yet. The money
  // is real, so this is not an error: ask the server and RevenueCat once more,
  // and close the paywall if either says Premium is on.
  const handleNotActive = async (pkg: PurchasesPackage) => {
    analytics.track({
      event_type: "Upgrade",
      event_properties: { ...upgradeProperties(pkg), type: "not_active" },
    });

    Alert.alert(
      t("plans.purchaseErrors.notActiveTitle"),
      t("plans.purchaseErrors.notActiveMessage"),
    );

    try {
      const [activation, customerInfo] = await Promise.all([
        activate("purchase"),
        payments.getCustomerInfo().then((info) => {
          if (info) {
            queryClient.setQueryData([PaymentCacheKey.CustomerInfo], info);
          }

          return info;
        }),
      ]);

      if (activation.confirmed || hasActivePremium(customerInfo)) {
        hasExited.current = true;
        haptics.success();
        activationRef.current = Promise.resolve();
        setShowSuccess(true);
      }
    } catch (error) {
      sendError(error);
    }
  };

  // One purchase at a time: a second tap before the store sheet is up would
  // start a second purchase. The mutation's own `isPending` lags a render.
  const purchaseInFlight = useRef(false);

  const purchasePackage = useMutation({
    mutationFn: payments.purchasePackage,
    onSettled: (_data, error) => {
      // A second purchase refused as already in progress leaves the first one
      // live, so its guard stays up until that one settles.
      if (error && mapPurchaseError(error) === "in_progress") return;

      purchaseInFlight.current = false;
    },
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

      // The store is already handling a purchase from an earlier tap. Nothing
      // went wrong, and the first one will report back by itself.
      if (kind === "in_progress") return;

      if (kind === "not_active") {
        sendError(e);

        return handleNotActive(pkg);
      }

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

          // The receipt is tied to a different Pegada account. Restoring again
          // will not change that, so say it instead of a vague error.
          if (isReceiptInUseError(restoreError)) {
            haptics.error();

            return Alert.alert(
              t("plans.restorePurchases.otherAccountTitle"),
              t("plans.restorePurchases.otherAccountMessage"),
            );
          }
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
              onPress: () => {
                purchaseInFlight.current = true;
                purchasePackage.mutate(pkg);
              },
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
  const [restorePending, setRestorePending] = useState(false);
  const locked = purchasePackage.isPending || showSuccess || restorePending;

  const [footerHeight, setFooterHeight] = useState(0);

  const { headline, subtitle } = usePaywallCopy(paywallTrigger);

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

  // On iOS the paywall is a sheet that starts below the status bar; Android
  // draws it full screen, under the status bar.
  const topInset = Platform.OS === "ios" ? 0 : insets.top;

  // At rest the close button sits in the hero's corner. Once the hero has
  // scrolled away, a bar fades in behind the button and the button rises into
  // it, so the plans and the table never slide under a bare floating button.
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const closeRise = theme.spacing[10] - theme.spacing[3];
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollY.value,
      [COLLAPSE_FROM, COLLAPSE_TO],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));
  const closeStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          scrollY.value,
          [COLLAPSE_FROM, COLLAPSE_TO],
          [0, -closeRise],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  return (
    <View testID="upgrade-wall-screen" style={styles.container}>
      <Stack.Screen options={{ gestureEnabled: !locked }} />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={styles.content}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          gap: theme.spacing[5],
          // The footer floats over the scroll, so its height is reserved here
          // and the last row can always scroll clear of it.
          paddingBottom: footerHeight + theme.spacing[4],
          paddingTop: topInset + theme.spacing[4],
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

        {/* The plan choice comes before the comparison, so it is on screen
            above the sticky footer on first paint. The billed price, the
            trial line, the renewal terms and Restore all live in the footer. */}
        <PlanPackages
          disabled={locked}
          selectedPackage={selectedOffering}
          setSelectedPackage={selectPackage}
        />

        {product && trialDays !== null ? (
          <TrialTimeline price={product.priceString} trialDays={trialDays} />
        ) : null}

        <ComparisonTable trigger={paywallTrigger} />
      </Animated.ScrollView>

      {/* No header bar: with Restore down in the footer, a bar would hold
          nothing but the close button. It floats over the hero's corner. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.collapsedBar,
          { height: topInset + theme.spacing[14] },
          barStyle,
        ]}
      >
        <Header intensity={100} style={styles.collapsedBarFill} />
        <CollapsedBarEdge style={styles.collapsedBarEdge} />
      </Animated.View>

      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.closeRow,
          { top: topInset + theme.spacing[10] },
          closeStyle,
        ]}
      >
        <CloseButton
          testID="upgrade-wall-close"
          disabled={locked}
          style={styles.closeOnHero}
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
      </Animated.View>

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
            if (!selectedOffering || purchaseInFlight.current) return;

            purchaseInFlight.current = true;
            purchasePackage.mutate(selectedOffering);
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
          onPendingChange={setRestorePending}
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
