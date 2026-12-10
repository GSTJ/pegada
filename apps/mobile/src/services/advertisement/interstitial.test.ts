/**
 * Two defects, both of which end with a CTA that does nothing.
 *
 * 1. `safeLoadAndShow` awaited the LOADED event with no bound. AdMob answers
 *    an unfillable request with ERROR, but a request that gets no answer at
 *    all produces neither event and the promise never settles. Every caller
 *    navigates after this resolves, so the button is dead with the screen
 *    still on it.
 * 2. In the Maestro build the interstitial is a full-screen view that eats
 *    every tap aimed at the screen behind it, on a schedule AdMob owns.
 *    22-new-match-journey.yaml budgets a blind 20s for it.
 */

// Metro defines this; jest does not. False is the shipping value, and it is
// what makes the module read the real ad unit ids rather than TestIds.
(globalThis as { __DEV__?: boolean }).__DEV__ = false;

const mockAd = {
  loaded: false,
  listeners: new Map<string, ((payload?: unknown) => void)[]>(),
  addAdEventListener(type: string, listener: (payload?: unknown) => void) {
    const existing = mockAd.listeners.get(type) ?? [];
    mockAd.listeners.set(type, [...existing, listener]);

    return () => {
      mockAd.listeners.set(
        type,
        (mockAd.listeners.get(type) ?? []).filter((it) => it !== listener),
      );
    };
  },
  removeAllListeners: () => mockAd.listeners.clear(),
  load: jest.fn(),
  // A real interstitial goes up and comes back down; the CLOSED listener is
  // registered before `show` is awaited, so emitting here is the shortest
  // faithful version of that.
  show: jest.fn(async () => {
    mockAd.emit("closed");
  }),
  emit(type: string) {
    for (const listener of mockAd.listeners.get(type) ?? []) listener();
  },
};

const mockConfig = { ENV: "development", MAESTRO_E2E: "0" };

jest.mock<Record<string, unknown>>("react-native", () => ({
  Platform: { select: (options: { ios: string }) => options.ios },
}));

type MockConsent = {
  canRequestAds: boolean;
  requestNonPersonalizedAdsOnly: boolean;
};

const mockConsent: {
  value: MockConsent;
  gather: jest.Mock<Promise<MockConsent>, []>;
} = {
  value: { canRequestAds: true, requestNonPersonalizedAdsOnly: false },
  gather: jest.fn(() => Promise.resolve(mockConsent.value)),
};

jest.mock<Record<string, unknown>>("./consent", () => ({
  readAdConsent: () => mockConsent.gather(),
}));

const mockCreateForAdRequest = jest.fn(
  (_id: string, _options: unknown) => mockAd,
);

jest.mock<Record<string, unknown>>("react-native-google-mobile-ads", () => ({
  AdEventType: {
    CLICKED: "clicked",
    CLOSED: "closed",
    ERROR: "error",
    LOADED: "loaded",
    OPENED: "opened",
  },
  InterstitialAd: {
    createForAdRequest: (id: string, options: unknown) =>
      mockCreateForAdRequest(id, options),
  },
  TestIds: { INTERSTITIAL: "test-interstitial" },
}));

jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  usePlanStatus: () => "free",
}));

jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { track: () => undefined },
}));

jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: () => undefined,
}));

jest.mock<Record<string, unknown>>("@/services/config", () => ({
  get config() {
    return mockConfig;
  },
}));

import {
  AD_LOAD_TIMEOUT_MS,
  createAdRequestSlot,
  createForAdRequestTracked,
  selectAdRequest,
} from "./interstitial";

const AD_IDS = { android: "android-unit", ios: "ios-unit" };

/** Drain the microtask queue the async/await transform builds up. */
const flush = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** Whether a promise has settled, as of right now. */
const settled = async (promise: Promise<unknown>) => {
  const marker = Symbol("pending");

  return (
    (await Promise.race([
      promise.then(
        () => marker,
        () => marker,
      ),
      Promise.resolve(marker).then(() => "pending"),
    ])) !== "pending"
  );
};

beforeEach(() => {
  mockAd.listeners.clear();
  mockAd.loaded = false;
  mockConfig.ENV = "development";
  mockConfig.MAESTRO_E2E = "0";
  mockConsent.value = {
    canRequestAds: true,
    requestNonPersonalizedAdsOnly: false,
  };
  mockConsent.gather.mockClear();
  mockCreateForAdRequest.mockClear();
  mockAd.load.mockClear();
  mockAd.show.mockClear();
  jest.useRealTimers();
});

describe("safeLoadAndShow", () => {
  it("gives up on an ad that never loads and never errors", async () => {
    jest.useFakeTimers();

    const { safeLoadAndShow } = createForAdRequestTracked(AD_IDS);
    const pending = safeLoadAndShow();

    // No LOADED, no ERROR — the case AdMob has no event for.
    await Promise.resolve();
    await expect(settled(pending)).resolves.toBe(false);

    jest.advanceTimersByTime(AD_LOAD_TIMEOUT_MS);

    await expect(pending).resolves.toBe(false);
    // The caller navigates instead of waiting; nothing was shown.
    expect(mockAd.show).not.toHaveBeenCalled();
  });

  it("still shows an ad that loads inside the budget", async () => {
    const { safeLoadAndShow } = createForAdRequestTracked(AD_IDS);
    const pending = safeLoadAndShow();

    await flush();
    mockAd.emit("loaded");

    await expect(pending).resolves.toBe(true);

    expect(mockAd.show).toHaveBeenCalled();
  });

  it("is a no-op in the Maestro build, with no ad object at all", async () => {
    mockConfig.MAESTRO_E2E = "1";

    const { safeLoadAndShow, interstitial } = createForAdRequestTracked(AD_IDS);

    await expect(safeLoadAndShow()).resolves.toBe(false);
    interstitial.load();
    await flush();

    expect(mockCreateForAdRequest).not.toHaveBeenCalled();
    expect(mockAd.show).not.toHaveBeenCalled();
  });

  it("keeps the ad in a production build even with the flag set", async () => {
    mockConfig.ENV = "production";
    mockConfig.MAESTRO_E2E = "1";

    const { interstitial } = createForAdRequestTracked(AD_IDS);

    interstitial.load();
    await flush();

    expect(mockCreateForAdRequest).toHaveBeenCalledTimes(1);
    expect(mockAd.load).toHaveBeenCalledTimes(1);
  });
});

describe("consent gating", () => {
  it("makes no ad request until consent has answered", async () => {
    let answer: (value: MockConsent) => void = () => {};
    mockConsent.gather.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );

    const { interstitial } = createForAdRequestTracked(AD_IDS);

    interstitial.load();
    await flush();

    // The UMP form is still up: no InterstitialAd, so no request.
    expect(mockCreateForAdRequest).not.toHaveBeenCalled();
    expect(mockAd.load).not.toHaveBeenCalled();

    answer({ canRequestAds: true, requestNonPersonalizedAdsOnly: false });
    await flush();

    expect(mockCreateForAdRequest).toHaveBeenCalledTimes(1);
    expect(mockAd.load).toHaveBeenCalledTimes(1);
  });

  it("never requests or shows an ad when consent says no", async () => {
    mockConsent.value = {
      canRequestAds: false,
      requestNonPersonalizedAdsOnly: true,
    };

    const { interstitial, safeLoadAndShow } = createForAdRequestTracked(AD_IDS);

    interstitial.load();

    await expect(safeLoadAndShow()).resolves.toBe(false);
    expect(mockCreateForAdRequest).not.toHaveBeenCalled();
    expect(mockAd.show).not.toHaveBeenCalled();
  });

  it("passes the consent result on as requestNonPersonalizedAdsOnly", async () => {
    mockConsent.value = {
      canRequestAds: true,
      requestNonPersonalizedAdsOnly: true,
    };

    const { interstitial } = createForAdRequestTracked(AD_IDS);

    interstitial.load();
    await flush();

    expect(mockCreateForAdRequest).toHaveBeenCalledWith(
      "ios-unit",
      expect.objectContaining({ requestNonPersonalizedAdsOnly: true }),
    );
  });

  it("builds the ad once however many times it is asked", async () => {
    const { interstitial, safeLoadAndShow } = createForAdRequestTracked(AD_IDS);

    interstitial.load();
    interstitial.load();
    const pending = safeLoadAndShow();

    await flush();
    mockAd.emit("loaded");
    await pending;

    expect(mockCreateForAdRequest).toHaveBeenCalledTimes(1);
  });
});

describe("the ad request slot", () => {
  it("builds once for a key and hands the same object back", () => {
    const slot = createAdRequestSlot();
    const create = jest.fn(() => ({
      interstitial: { load: () => {} },
      safeLoadAndShow: async () => false,
    }));

    // Two renders of the same screen. Before this existed,
    // createForAdRequestTracked ran on every one of them: a new
    // InterstitialAd, a new listener set and a new ad request each time, and
    // the identity change re-fired the load() effect too.
    const first = slot("key", create);
    const second = slot("key", create);

    expect(create).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  it("rebuilds when the key changes, so upgrading swaps the ad out", () => {
    const slot = createAdRequestSlot();
    const create = jest.fn(() => ({
      interstitial: { load: () => {} },
      safeLoadAndShow: async () => false,
    }));

    const free = slot("false|ios|android|dog", create);
    const premium = slot("true|ios|android|dog", create);

    expect(create).toHaveBeenCalledTimes(2);
    expect(premium).not.toBe(free);
  });
});

describe("selectAdRequest", () => {
  const keywords = ["dog"];

  // Whether a request is the real one is read from what it does, not from what
  // it is made of: the real one puts the ad up, the inert one never touches it.
  const showsAnAd = async (request: ReturnType<typeof selectAdRequest>) => {
    mockAd.show.mockClear();
    mockAd.loaded = true;

    await request.safeLoadAndShow();

    return mockAd.show.mock.calls.length > 0;
  };

  it("builds a real interstitial only for a confirmed free user", async () => {
    const request = selectAdRequest(
      createAdRequestSlot(),
      "free",
      AD_IDS,
      keywords,
    );

    await expect(showsAnAd(request)).resolves.toBe(true);
  });

  it.each(["unknown", "premium"] as const)(
    "gives a %s user the inert object, with no ad request made",
    async (status) => {
      const request = selectAdRequest(
        createAdRequestSlot(),
        status,
        AD_IDS,
        keywords,
      );

      await expect(showsAnAd(request)).resolves.toBe(false);
    },
  );

  it("swaps in the real interstitial when unknown resolves to free", async () => {
    const slot = createAdRequestSlot();

    const whileUnknown = selectAdRequest(slot, "unknown", AD_IDS, keywords);
    const afterResolve = selectAdRequest(slot, "free", AD_IDS, keywords);

    await expect(showsAnAd(whileUnknown)).resolves.toBe(false);
    await expect(showsAnAd(afterResolve)).resolves.toBe(true);
  });

  it("swaps the real interstitial out after an upgrade", async () => {
    const slot = createAdRequestSlot();

    selectAdRequest(slot, "free", AD_IDS, keywords);
    const afterUpgrade = selectAdRequest(slot, "premium", AD_IDS, keywords);

    await expect(showsAnAd(afterUpgrade)).resolves.toBe(false);
  });
});
