const mockStore = new Map<string, string>();

jest.mock<Record<string, unknown>>("@/services/storage", () => ({
  StorageKeys: { AdFrequency: "adFrequency" },
  getData: async (key: string) => mockStore.get(key) ?? null,
  storeData: async (key: string, value: string) => {
    mockStore.set(key, value);
    return value;
  },
}));

import {
  INITIAL_AD_FREQUENCY_STATE,
  parseAdFrequencyState,
  recordInterstitialShown,
  recordMatch,
  shouldShowInterstitial,
  withAdShown,
  withMatch,
} from "./frequency";

beforeEach(() => {
  mockStore.clear();
});

describe("shouldShowInterstitial", () => {
  it("never shows on the first two matches", () => {
    let state = INITIAL_AD_FREQUENCY_STATE;

    state = withMatch(state);
    expect(shouldShowInterstitial(state)).toBe(false);

    state = withMatch(state);
    expect(shouldShowInterstitial(state)).toBe(false);
  });

  it("allows the first ad on the third match", () => {
    const state = [1, 2, 3].reduce(withMatch, INITIAL_AD_FREQUENCY_STATE);

    expect(shouldShowInterstitial(state)).toBe(true);
  });

  it("allows at most one ad per three matches", () => {
    let state = [1, 2, 3].reduce(withMatch, INITIAL_AD_FREQUENCY_STATE);
    state = withAdShown(state);

    const shown: boolean[] = [];

    for (let match = 4; match <= 9; match++) {
      state = withMatch(state);
      const due = shouldShowInterstitial(state);
      shown.push(due);

      if (due) state = withAdShown(state);
    }

    // Matches 4, 5 quiet; 6 due; 7, 8 quiet; 9 due.
    expect(shown).toStrictEqual([false, false, true, false, false, true]);
  });

  it("keeps an ad due until it is actually shown", () => {
    // A match whose ad timed out or was skipped must not burn the slot.
    const state = [1, 2, 3, 4].reduce(withMatch, INITIAL_AD_FREQUENCY_STATE);

    expect(shouldShowInterstitial(state)).toBe(true);
  });
});

describe("persistence", () => {
  it("counts matches across screens and launches", async () => {
    await expect(recordMatch()).resolves.toBe(false);
    await expect(recordMatch()).resolves.toBe(false);
    await expect(recordMatch()).resolves.toBe(true);

    expect(JSON.parse(mockStore.get("adFrequency") ?? "{}")).toStrictEqual({
      lifetimeMatches: 3,
      matchesSinceLastAd: 3,
    });
  });

  it("restarts the since-last-ad count when an ad is shown", async () => {
    await recordMatch();
    await recordMatch();
    await recordMatch();

    await recordInterstitialShown();

    expect(JSON.parse(mockStore.get("adFrequency") ?? "{}")).toStrictEqual({
      lifetimeMatches: 3,
      matchesSinceLastAd: 0,
    });

    await expect(recordMatch()).resolves.toBe(false);
    await expect(recordMatch()).resolves.toBe(false);
    await expect(recordMatch()).resolves.toBe(true);
  });
});

describe("parseAdFrequencyState", () => {
  it.each([null, "", "not json", "null", "[]", '{"lifetimeMatches":"x"}'])(
    "starts over from %p",
    (raw) => {
      expect(parseAdFrequencyState(raw)).toStrictEqual(
        INITIAL_AD_FREQUENCY_STATE,
      );
    },
  );

  it("drops negative and fractional counts", () => {
    expect(
      parseAdFrequencyState('{"lifetimeMatches":-4,"matchesSinceLastAd":2.9}'),
    ).toStrictEqual({ lifetimeMatches: 0, matchesSinceLastAd: 2 });
  });
});
