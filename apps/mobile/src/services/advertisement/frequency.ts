import { getData, StorageKeys, storeData } from "@/services/storage";

/**
 * How many matches an install gets before the first interstitial. The first
 * two are the app's best moments (and the ones that decide whether someone
 * stays), so they are never interrupted.
 */
export const MATCHES_BEFORE_FIRST_AD = 2;

/** At most one interstitial per this many matches. */
export const MATCHES_BETWEEN_ADS = 3;

export type AdFrequencyState = {
  /** Every match this install has had, the one on screen included. */
  lifetimeMatches: number;
  /** Matches since the last ad was shown, the one on screen included. */
  matchesSinceLastAd: number;
};

export const INITIAL_AD_FREQUENCY_STATE: AdFrequencyState = {
  lifetimeMatches: 0,
  matchesSinceLastAd: 0,
};

const toCount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

/** Storage is untrusted: anything that is not a pair of counts starts over. */
export const parseAdFrequencyState = (raw: string | null): AdFrequencyState => {
  if (!raw) return INITIAL_AD_FREQUENCY_STATE;

  try {
    const parsed = JSON.parse(raw) as Partial<AdFrequencyState> | null;

    return {
      lifetimeMatches: toCount(parsed?.lifetimeMatches),
      matchesSinceLastAd: toCount(parsed?.matchesSinceLastAd),
    };
  } catch {
    return INITIAL_AD_FREQUENCY_STATE;
  }
};

/** The state after one more match. */
export const withMatch = (state: AdFrequencyState): AdFrequencyState => ({
  lifetimeMatches: state.lifetimeMatches + 1,
  matchesSinceLastAd: state.matchesSinceLastAd + 1,
});

/** The state after an interstitial was shown. */
export const withAdShown = (state: AdFrequencyState): AdFrequencyState => ({
  ...state,
  matchesSinceLastAd: 0,
});

/**
 * Whether the match on screen may be followed by an interstitial.
 *
 * Both counters include the match on screen, so with the defaults the first
 * ad can land on the 3rd match (2 before it) and the next on the 6th.
 */
export const shouldShowInterstitial = (state: AdFrequencyState): boolean =>
  state.lifetimeMatches > MATCHES_BEFORE_FIRST_AD &&
  state.matchesSinceLastAd >= MATCHES_BETWEEN_ADS;

const readState = async () =>
  parseAdFrequencyState(await getData(StorageKeys.AdFrequency));

const writeState = (state: AdFrequencyState) =>
  storeData(StorageKeys.AdFrequency, JSON.stringify(state));

/**
 * Counts the match that just happened, and says whether an ad is due after it.
 * Call once per match screen.
 */
export const recordMatch = async (): Promise<boolean> => {
  const next = withMatch(await readState());

  await writeState(next);

  return shouldShowInterstitial(next);
};

/** Starts the "3 matches since the last ad" count over. */
export const recordInterstitialShown = async () => {
  await writeState(withAdShown(await readState()));
};
