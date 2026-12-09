const mockAdsConsent = {
  requestInfoUpdate: jest.fn(),
  loadAndShowConsentFormIfRequired: jest.fn(),
  getConsentInfo: jest.fn(),
  getGdprApplies: jest.fn(),
  getTCString: jest.fn(),
  getUserChoices: jest.fn(),
};

// Delegating, because jest hoists this factory above the `const` it reads.
jest.mock<Record<string, unknown>>("react-native-google-mobile-ads", () => ({
  AdsConsent: {
    requestInfoUpdate: (options: unknown) =>
      mockAdsConsent.requestInfoUpdate(options),
    loadAndShowConsentFormIfRequired: () =>
      mockAdsConsent.loadAndShowConsentFormIfRequired(),
    getConsentInfo: () => mockAdsConsent.getConsentInfo(),
    getGdprApplies: () => mockAdsConsent.getGdprApplies(),
    getTCString: () => mockAdsConsent.getTCString(),
    getUserChoices: () => mockAdsConsent.getUserChoices(),
  },
}));

const mockLocales = { regionCode: "US" as string | null };

jest.mock<Record<string, unknown>>("expo-localization", () => ({
  getLocales: () => [{ regionCode: mockLocales.regionCode }],
}));

jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: () => undefined,
}));

import {
  gatherAdConsent,
  readAdConsent,
  resetAdConsentForTest,
  resolveAdConsent,
} from "./consent";

beforeEach(() => {
  resetAdConsentForTest();
  mockAdsConsent.requestInfoUpdate.mockReset().mockResolvedValue({});
  mockAdsConsent.loadAndShowConsentFormIfRequired
    .mockReset()
    .mockResolvedValue({ canRequestAds: true });
  mockAdsConsent.getConsentInfo
    .mockReset()
    .mockResolvedValue({ canRequestAds: false });
  mockAdsConsent.getGdprApplies.mockReset().mockResolvedValue(false);
  mockAdsConsent.getTCString.mockReset().mockResolvedValue("");
  mockLocales.regionCode = "US";
  mockAdsConsent.getUserChoices
    .mockReset()
    .mockResolvedValue({ selectPersonalisedAds: false });
});

describe("resolveAdConsent", () => {
  it.each([
    // [gdprApplies, personalizedAdsAllowed, nonPersonalizedOnly]
    [false, true, false],
    [false, false, false],
    [true, true, false],
    [true, false, true],
  ])(
    "gdpr=%p personalized=%p -> nonPersonalizedOnly=%p",
    (gdprApplies, personalizedAdsAllowed, expected) => {
      expect(
        resolveAdConsent({
          canRequestAds: true,
          gdprApplies,
          personalizedAdsAllowed,
        }),
      ).toStrictEqual({
        canRequestAds: true,
        requestNonPersonalizedAdsOnly: expected,
      });
    },
  );
});

describe("gatherAdConsent", () => {
  it("asks for the consent info, then the form, before answering", async () => {
    await gatherAdConsent();

    expect(
      mockAdsConsent.requestInfoUpdate.mock.invocationCallOrder[0]!,
    ).toBeLessThan(
      mockAdsConsent.loadAndShowConsentFormIfRequired.mock
        .invocationCallOrder[0]!,
    );
  });

  it("allows personalized ads outside GDPR regions", async () => {
    await expect(gatherAdConsent()).resolves.toStrictEqual({
      canRequestAds: true,
      requestNonPersonalizedAdsOnly: false,
    });
  });

  it("degrades to non-personalized in the EEA with no personalization consent", async () => {
    mockAdsConsent.getGdprApplies.mockResolvedValue(true);

    await expect(gatherAdConsent()).resolves.toStrictEqual({
      canRequestAds: true,
      requestNonPersonalizedAdsOnly: true,
    });
  });

  it.each(["DE", "FR", "GB", "CH", "NO"])(
    "forces non-personalized in %s when no message was served and there is no TC string",
    async (region) => {
      mockLocales.regionCode = region;

      await expect(gatherAdConsent()).resolves.toStrictEqual({
        canRequestAds: true,
        requestNonPersonalizedAdsOnly: true,
      });
      // There is no choice on record to read, and none may widen the answer.
      expect(mockAdsConsent.getUserChoices).not.toHaveBeenCalled();
    },
  );

  it("trusts a TC string over the region when GDPR is reported as not applying", async () => {
    mockLocales.regionCode = "DE";
    mockAdsConsent.getTCString.mockResolvedValue("CPxyz");

    await expect(gatherAdConsent()).resolves.toStrictEqual({
      canRequestAds: true,
      requestNonPersonalizedAdsOnly: false,
    });
  });

  it("keeps personalized ads outside the GDPR regions when no message was served", async () => {
    mockLocales.regionCode = "BR";

    await expect(gatherAdConsent()).resolves.toStrictEqual({
      canRequestAds: true,
      requestNonPersonalizedAdsOnly: false,
    });
  });

  it("falls back to non-personalized when the TC string cannot be read", async () => {
    mockAdsConsent.getTCString.mockRejectedValue(new Error("native"));

    await expect(gatherAdConsent()).resolves.toStrictEqual({
      canRequestAds: true,
      requestNonPersonalizedAdsOnly: true,
    });
  });

  it("keeps personalized ads for an EEA user who opted in", async () => {
    mockAdsConsent.getGdprApplies.mockResolvedValue(true);
    mockAdsConsent.getUserChoices.mockResolvedValue({
      selectPersonalisedAds: true,
    });

    await expect(gatherAdConsent()).resolves.toStrictEqual({
      canRequestAds: true,
      requestNonPersonalizedAdsOnly: false,
    });
  });

  it("requests no ads when consent is required and not given", async () => {
    mockAdsConsent.loadAndShowConsentFormIfRequired.mockResolvedValue({
      canRequestAds: false,
    });

    await expect(gatherAdConsent()).resolves.toStrictEqual({
      canRequestAds: false,
      requestNonPersonalizedAdsOnly: true,
    });
  });

  it("falls back to the stored answer when the form cannot load", async () => {
    mockAdsConsent.loadAndShowConsentFormIfRequired.mockRejectedValue(
      new Error("offline"),
    );
    mockAdsConsent.getConsentInfo.mockResolvedValue({ canRequestAds: true });

    await expect(gatherAdConsent()).resolves.toMatchObject({
      canRequestAds: true,
    });
  });

  it("requests no ads when nothing can be read at all", async () => {
    mockAdsConsent.loadAndShowConsentFormIfRequired.mockRejectedValue(
      new Error("offline"),
    );
    mockAdsConsent.getConsentInfo.mockRejectedValue(new Error("offline"));

    await expect(gatherAdConsent()).resolves.toMatchObject({
      canRequestAds: false,
    });
  });

  it("runs the flow once per session, but retries a refusal", async () => {
    await gatherAdConsent();
    await gatherAdConsent();

    expect(mockAdsConsent.requestInfoUpdate).toHaveBeenCalledTimes(1);

    resetAdConsentForTest();
    mockAdsConsent.loadAndShowConsentFormIfRequired.mockResolvedValue({
      canRequestAds: false,
    });

    await gatherAdConsent();
    await gatherAdConsent();

    expect(mockAdsConsent.requestInfoUpdate).toHaveBeenCalledTimes(3);
  });
});

describe("readAdConsent", () => {
  it("answers no ads without starting the flow when none has run", async () => {
    await expect(readAdConsent()).resolves.toStrictEqual({
      canRequestAds: false,
      requestNonPersonalizedAdsOnly: true,
    });
    expect(mockAdsConsent.requestInfoUpdate).not.toHaveBeenCalled();
    expect(
      mockAdsConsent.loadAndShowConsentFormIfRequired,
    ).not.toHaveBeenCalled();
  });

  it("hands back what the session already gathered, form untouched", async () => {
    const gathered = await gatherAdConsent();

    mockAdsConsent.loadAndShowConsentFormIfRequired.mockClear();

    await expect(readAdConsent()).resolves.toStrictEqual(gathered);
    expect(
      mockAdsConsent.loadAndShowConsentFormIfRequired,
    ).not.toHaveBeenCalled();
  });

  it("waits for a flow that is still running instead of opening a second one", async () => {
    const gathering = gatherAdConsent();
    const reading = readAdConsent();

    await expect(reading).resolves.toStrictEqual(await gathering);
    expect(mockAdsConsent.requestInfoUpdate).toHaveBeenCalledTimes(1);
  });
});
