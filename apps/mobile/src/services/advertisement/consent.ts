import { getLocales } from "expo-localization";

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
 * ISO 3166 regions where GDPR (or the UK / Swiss equivalent) applies: the EU
 * 27, the three other EEA states, the UK and Switzerland. Only a fallback, for
 * when the UMP SDK has no TCF message to tell us.
 */
export const GDPR_REGIONS: ReadonlySet<string> = new Set([
  "AT",
  "BE",
  "BG",
  "HR",
  "CY",
  "CZ",
  "DK",
  "EE",
  "FI",
  "FR",
  "DE",
  "GR",
  "HU",
  "IE",
  "IT",
  "LV",
  "LT",
  "LU",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SK",
  "SI",
  "ES",
  "SE",
  "IS",
  "LI",
  "NO",
  "GB",
  "CH",
]);

const isInGdprRegion = () => {
  const region = getLocales()[0]?.regionCode?.toUpperCase();

  return region ? GDPR_REGIONS.has(region) : false;
};

/**
 * Personalized ads only when GDPR does not apply, or it applies and the user
 * opted in. A user under GDPR with no choice on record
 * ("does not allow") degrades to non-personalized rather than to personalized.
 * A region where UMP serves no message at all never reaches this function as
 * "GDPR does not apply": `gather` checks for that case first.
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
    // `getGdprApplies` reads `IABTCF_gdprApplies`, which stays false when UMP
    // never serves a TCF message (no message published for the region, or one
    // that failed to load). That false means "no answer", not "GDPR does not
    // apply", so it only counts when a TC string is on record. Without one the
    // device region decides, and an EEA / UK / CH device stays non-personalized.
    const gdprApplies = await AdsConsent.getGdprApplies();

    if (!gdprApplies && !(await AdsConsent.getTCString()) && isInGdprRegion()) {
      // No message was served, so there is no choice to read: forced.
      return { canRequestAds, requestNonPersonalizedAdsOnly: true };
    }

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

/**
 * What the session already settled, and never a form. Callers that run at a
 * moment the user is not in a position to answer one (the match celebration)
 * read this instead of `gatherAdConsent`: it waits for a flow that is already
 * running, and answers "no ads" when none has started or the last one was
 * refused, rather than starting one.
 */
export const readAdConsent = (): Promise<AdConsent> =>
  pending ?? Promise.resolve(NO_ADS);

/** Test seam: forgets the session's answer. */
export const resetAdConsentForTest = () => {
  pending = undefined;
};
