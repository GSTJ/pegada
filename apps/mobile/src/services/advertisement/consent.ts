import { AdsConsent } from "react-native-google-mobile-ads";

import { sendError } from "@/services/error-tracking";

export type AdConsent = {
  /** False means no ad may be requested at all, not even a non-personalized one. */
  canRequestAds: boolean;
  requestNonPersonalizedAdsOnly: boolean;
};

type ConsentFacts = {
  canRequestAds: boolean;
  /** True when the user is under GDPR (EEA / UK). */
  gdprApplies: boolean;
  /** Purpose 4 of the TCF: the user said yes to personalized ads. */
  personalizedAdsAllowed: boolean;
};

/**
 * Personalized ads only when GDPR does not apply, or it applies and the user
 * opted in. A region with no UMP message configured in AdMob has no choice on
 * record, which lands here as "does not allow" and degrades to non-personalized
 * rather than to personalized.
 */
export const resolveAdConsent = ({
  canRequestAds,
  gdprApplies,
  personalizedAdsAllowed,
}: ConsentFacts): AdConsent => ({
  canRequestAds,
  requestNonPersonalizedAdsOnly: gdprApplies && !personalizedAdsAllowed,
});

const NO_ADS: AdConsent = {
  canRequestAds: false,
  requestNonPersonalizedAdsOnly: true,
};

const getCanRequestAds = async () => {
  try {
    // Shows the form when the user's region needs one and none was answered.
    const info = await AdsConsent.loadAndShowConsentFormIfRequired();

    return info.canRequestAds;
  } catch (error) {
    sendError(error);
  }

  try {
    // Offline or a form that failed to load: what an earlier session stored
    // still counts, so a user who already answered keeps seeing ads.
    const info = await AdsConsent.getConsentInfo();

    return info.canRequestAds;
  } catch {
    return false;
  }
};

const gather = async (): Promise<AdConsent> => {
  try {
    await AdsConsent.requestInfoUpdate({ tagForUnderAgeOfConsent: false });
  } catch (error) {
    // Not fatal: the stored status below is still readable.
    sendError(error);
  }

  const canRequestAds = await getCanRequestAds();

  if (!canRequestAds) return NO_ADS;

  try {
    const gdprApplies = await AdsConsent.getGdprApplies();
    const choices = gdprApplies ? await AdsConsent.getUserChoices() : undefined;
    const personalizedAdsAllowed = choices?.selectPersonalisedAds ?? true;

    return resolveAdConsent({
      canRequestAds,
      gdprApplies,
      personalizedAdsAllowed,
    });
  } catch (error) {
    sendError(error);

    // Cannot tell what the user chose, so assume the safer answer.
    return { canRequestAds, requestNonPersonalizedAdsOnly: true };
  }
};

let pending: Promise<AdConsent> | undefined;

/**
 * Runs the UMP flow once per app session and hands the same answer to every
 * caller, so a second ad object does not open a second consent form. A
 * "cannot request ads" answer is not kept: it is retried on the next ask,
 * because it may only have been a network failure.
 */
export const gatherAdConsent = (): Promise<AdConsent> => {
  pending ??= gather().then((consent) => {
    if (!consent.canRequestAds) pending = undefined;

    return consent;
  });

  return pending;
};

/** Test seam: forgets the session's answer. */
export const resetAdConsentForTest = () => {
  pending = undefined;
};
