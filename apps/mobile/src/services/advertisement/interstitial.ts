import type { PlanStatus } from "@/services/payments";

import { useRef } from "react";
import { Platform } from "react-native";

import {
  AdEventType,
  InterstitialAd,
  TestIds,
} from "react-native-google-mobile-ads";

import { usePlanStatus } from "@/hooks/use-payments";
import { analytics } from "@/services/analytics";
import { isMaestroE2EBuild } from "@/services/e2e";
import { sendError } from "@/services/error-tracking";

import { readAdConsent } from "./consent";

const DEFAULT_AD_KEYWORDS = ["dog", "animals", "pets", "puppies"];

/**
 * How long an interstitial gets to load before the caller stops waiting for
 * it.
 *
 * Callers `await safeLoadAndShow()` and then navigate, so this wait is the
 * user's wait: on NewMatch, "Keep Swiping" sits behind it ("Send a Message"
 * never waits on an ad). AdMob answers a request that cannot be filled with an ERROR
 * event, but a request that never gets an answer at all — no fill in a slow
 * region, a network that accepted the connection and went quiet — produces
 * neither LOADED nor ERROR, and the promise below never settles. The button
 * is then simply dead, with the screen still on it.
 *
 * Five seconds is longer than a normal fill (hundreds of ms) and short enough
 * that a user who hits the bad case reads it as slow rather than broken.
 */
export const AD_LOAD_TIMEOUT_MS = 5_000;

/** Distinguishable from any value an ad event could resolve with. */
const TIMED_OUT = Symbol("ad-load-timed-out");

const withTimeout = async <T>(promise: Promise<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/** What every suppressed path returns: present, inert, resolves immediately. */
const noInterstitial = () => ({
  interstitial: { load: () => {} },
  safeLoadAndShow: () => Promise.resolve(false),
});

const waitForEvent = (ad: InterstitialAd, type: AdEventType) => {
  return new Promise((resolve, reject) => {
    ad.addAdEventListener(type, resolve);
    ad.addAdEventListener(AdEventType.ERROR, reject);
  });
};

const trackAdEvents = (ad: InterstitialAd) => {
  const trackEventTypes = [
    AdEventType.LOADED,
    AdEventType.OPENED,
    AdEventType.CLOSED,
    AdEventType.CLICKED,
  ];

  for (const eventType of trackEventTypes) {
    ad.addAdEventListener(eventType, () => {
      analytics.track({
        event_type: "Advertisement",
        event_properties: { action: eventType, type: "Interstitial" },
      });
    });
  }
};

export const createForAdRequestTracked = (
  interstitialAdIds: { ios: string; android: string },
  keywords = DEFAULT_AD_KEYWORDS,
): {
  interstitial: {
    load: () => void;
  };
  /** Resolves true when an ad was put on screen and has been closed. */
  safeLoadAndShow: () => Promise<boolean>;
} => {
  // A full-screen interstitial in an E2E build eats every tap aimed at the
  // screen behind it for as long as it is up, and it appears on a schedule
  // AdMob owns, so no flow can wait for it deterministically —
  // 22-new-match-journey.yaml budgets a blind 20s for exactly this. Suppressed
  // outright in the Maestro build; see isMaestroE2EBuild for why it cannot
  // leak into a shipped one.
  if (isMaestroE2EBuild()) return noInterstitial();

  const interstitialAdId = Platform.select(interstitialAdIds);

  const adId = __DEV__ ? TestIds.INTERSTITIAL : (interstitialAdId ?? "");

  /**
   * The ad object only exists once consent has answered (it is gathered when
   * the Swipe screen mounts, and only read here): no `InterstitialAd`
   * is built, and so no ad request is made, for a user who has not agreed to
   * one. Built at most once per request object.
   */
  const build = async () => {
    // Read, never gathered: the consent form is the Swipe screen's job, so
    // it cannot land on top of a match.
    const consent = await readAdConsent();

    if (!consent.canRequestAds) return undefined;

    const ad = InterstitialAd.createForAdRequest(adId, {
      requestNonPersonalizedAdsOnly: consent.requestNonPersonalizedAdsOnly,
      keywords,
    });

    trackAdEvents(ad);

    const loadedPromise = waitForEvent(ad, AdEventType.LOADED);

    // Used to catch errors before the AD is loaded
    const removeErrorListener = ad.addAdEventListener(
      AdEventType.ERROR,
      sendError,
    );

    ad.load();

    return { ad, loadedPromise, removeErrorListener };
  };

  let building: ReturnType<typeof build> | undefined;

  const start = () => {
    building ??= build();

    return building;
  };

  const load = () => {
    start().catch(sendError);
  };

  /** Consent, then the ad request, then the LOADED event. */
  const prepare = async () => {
    const ready = await start();

    if (!ready) return undefined;

    // Remove the error listener so we don't send errors twice
    ready.removeErrorListener();

    if (!ready.ad.loaded) await ready.loadedPromise;

    return ready;
  };

  const safeLoadAndShow = async () => {
    let ad: InterstitialAd | undefined;

    try {
      const preparing = prepare();

      // Bounded: the caller navigates once this resolves, so an ad that never
      // loads and never errors would leave the button dead forever. Timing out
      // means no ad this time, not no navigation. One budget covers consent,
      // the request and the load: a user still answering the consent form is
      // simply not shown an ad on this exit.
      preparing.catch(() => undefined);

      const ready = await withTimeout(preparing, AD_LOAD_TIMEOUT_MS);

      if (ready === TIMED_OUT) {
        building
          ?.then((it) => it?.ad.removeAllListeners())
          .catch(() => undefined);

        return false;
      }

      if (!ready) return false;

      ({ ad } = ready);

      const adClosedPromise = waitForEvent(ad, AdEventType.CLOSED);

      await ad.show();

      await adClosedPromise;

      return true;
    } catch (error) {
      sendError(error);

      return false;
    } finally {
      ad?.removeAllListeners();
    }
  };

  return {
    interstitial: { load },
    safeLoadAndShow,
  };
};

type AdRequest = ReturnType<typeof createForAdRequestTracked>;

/**
 * Holds one value, rebuilt only when its key changes.
 *
 * `createForAdRequestTracked` is not a pure function of its arguments: it
 * constructs an InterstitialAd, registers listeners on it and starts an ad
 * request. Called straight from a hook body it therefore ran on EVERY render
 * of the screen, and since each call returned a fresh object, the `useEffect`
 * below saw a new dependency every time and fired `load()` again. One
 * NewMatch mount was worth as many ad objects, listener sets and network
 * requests as it had renders.
 *
 * Deliberately a slot per hook instance rather than a module-level cache:
 * `safeLoadAndShow` ends with `removeAllListeners()`, so an interstitial that
 * outlived its screen would come back stripped of the LOADED promise and the
 * analytics listeners it was built with.
 *
 * Exported for the test — this is the part with the bug in it.
 */
export const createAdRequestSlot = () => {
  let current: { key: string; value: AdRequest } | undefined;

  return (key: string, create: () => AdRequest): AdRequest => {
    if (current?.key !== key) current = { key, value: create() };

    return current.value;
  };
};

/**
 * Picks the ad request for a plan status. Only a confirmed `free` user gets a
 * real interstitial: `premium` never sees an ad, and `unknown` (CustomerInfo
 * still resolving) gets the inert object so a paying user never gets an ad
 * flash at launch. The status is part of the slot key, so the real request is
 * built the moment it resolves to `free`, and swapped out on an upgrade.
 *
 * Exported for the test.
 */
export const selectAdRequest = (
  slot: ReturnType<typeof createAdRequestSlot>,
  status: PlanStatus,
  interstitialAdIds: { ios: string; android: string },
  keywords: string[],
) =>
  slot(
    `${status}|${interstitialAdIds.ios}|${interstitialAdIds.android}|${keywords.join(",")}`,
    () =>
      status === "free"
        ? createForAdRequestTracked(interstitialAdIds, keywords)
        : noInterstitial(),
  );

export const useForAdRequestTracked: typeof createForAdRequestTracked = (
  interstitialAdIds,
  keywords = DEFAULT_AD_KEYWORDS,
) => {
  // Only a confirmed free user gets a real request: premium never sees an ad,
  // and an unknown plan reads as no ad until we know the user is free. The
  // status is part of the slot key, so upgrading mid-session swaps the inert
  // object in.
  const status = usePlanStatus();

  const slot = useRef(createAdRequestSlot()).current;

  // Not loaded here. Whether this screen is going to show an ad at all is the
  // caller's call (see ./frequency), and a request, or a consent form, for an
  // ad that is never shown is cost with no return. The caller calls
  // `interstitial.load()` when one is due.
  return selectAdRequest(slot, status, interstitialAdIds, keywords);
};
