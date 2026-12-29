import { formatBannerDistance } from "./distance-unit";

jest.mock<Record<string, unknown>>("expo-localization", () => ({
  getLocales: () => [{ measurementSystem: "metric" }],
}));

const NBSP = "\u00A0";

describe("formatBannerDistance", () => {
  it("groups thousands for the locale", () => {
    expect(
      formatBannerDistance(9973, { locale: "en-US", unit: "kilometer" }),
    ).toBe(`9,973${NBSP}km`);
    expect(
      formatBannerDistance(9973, { locale: "pt-BR", unit: "kilometer" }),
    ).toBe(`9.973${NBSP}km`);
  });

  it("converts to miles when asked", () => {
    expect(formatBannerDistance(10, { locale: "en-US", unit: "mile" })).toBe(
      `6${NBSP}mi`,
    );
  });

  it("never shows a far card as zero", () => {
    expect(
      formatBannerDistance(0.4, { locale: "en-US", unit: "kilometer" }),
    ).toBe(`1${NBSP}km`);
  });
});
