import {
  formatBannerDistance,
  getDistanceUnit,
  kilometersToUnit,
} from "./distance-unit";

jest.mock<Record<string, unknown>>("expo-localization", () => ({
  getLocales: () => [{ measurementSystem: "metric" }],
}));

const NBSP = "\u00A0";

describe("getDistanceUnit", () => {
  it("uses miles for the US and the UK and kilometers for everyone else", () => {
    expect(getDistanceUnit("us")).toBe("mile");
    expect(getDistanceUnit("uk")).toBe("mile");
    expect(getDistanceUnit("metric")).toBe("kilometer");
    expect(getDistanceUnit(null)).toBe("kilometer");
    expect(getDistanceUnit(undefined)).toBe("kilometer");
  });
});

describe("kilometersToUnit", () => {
  it("only converts for miles", () => {
    expect(kilometersToUnit(10, "kilometer")).toBe(10);
    expect(kilometersToUnit(10, "mile")).toBeCloseTo(6.21371);
  });
});

describe("formatBannerDistance", () => {
  it("keeps the number and the unit on one line", () => {
    for (const locale of ["pt-BR", "en-US"]) {
      const text = formatBannerDistance(5, { locale, unit: "kilometer" });

      expect(text).toContain(NBSP);
      expect(text).not.toContain(" ");
      expect(text).toMatch(/^5 km$/u);
    }
  });

  it("groups thousands for the locale", () => {
    expect(
      formatBannerDistance(9973, { locale: "en-US", unit: "kilometer" }),
    ).toBe(`9,973${NBSP}km`);
    expect(
      formatBannerDistance(9973, { locale: "pt-BR", unit: "kilometer" }),
    ).toBe(`9.973${NBSP}km`);
  });

  it("rounds to a whole number", () => {
    expect(
      formatBannerDistance(48.6, { locale: "en-US", unit: "kilometer" }),
    ).toBe(`49${NBSP}km`);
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
