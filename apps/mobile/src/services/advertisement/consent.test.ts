const mockAdsConsent = {
  requestInfoUpdate: jest.fn(),
  loadAndShowConsentFormIfRequired: jest.fn(),
  getConsentInfo: jest.fn(),
  getGdprApplies: jest.fn(),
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
    getUserChoices: () => mockAdsConsent.getUserChoices(),
  },
}));

jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: () => undefined,
}));

import {
  gatherAdConsent,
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
