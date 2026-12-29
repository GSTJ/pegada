const mockLocales: { measurementSystem: string | null }[] = [
  { measurementSystem: "metric" },
];

jest.mock<Record<string, unknown>>("expo-localization", () => ({
  getLocales: () => mockLocales,
}));

import {
  formatDistance,
  formatDistanceRange,
  getDistanceUnit,
} from "./distance";

const NBSP = "\u00A0";

// Mirrors the "distance.km" / "distance.mi" strings in the locale files.
const translate = (key: string, { value }: { value: string }) =>
  `${value}${NBSP}${key === "distance.mi" ? "mi" : "km"}`;

describe("getDistanceUnit", () => {
  it.each([
    ["us", "mile"],
    ["uk", "mile"],
    ["metric", "kilometer"],
    [null, "kilometer"],
  ] as const)("%p -> %p", (system, unit) => {
    expect(getDistanceUnit(system)).toBe(unit);
  });
});

describe("formatDistance", () => {
  it("never rounds a nearby dog down to zero", () => {
    expect(
      formatDistance(0.2, { locale: "en-US", translate, unit: "kilometer" }),
    ).toBe(`1${NBSP}km`);
  });

  it("uses the device unit when none is passed", () => {
    mockLocales[0] = { measurementSystem: "us" };

    expect(formatDistance(100, { locale: "en-US", translate })).toBe(
      `62${NBSP}mi`,
    );
  });

  it("never asks Intl to print the unit", () => {
    const spy = jest.spyOn(Intl, "NumberFormat");

    formatDistance(16, { locale: "en-US", translate, unit: "kilometer" });

    for (const [, options] of spy.mock.calls) {
      expect(options?.style).not.toBe("unit");
    }

    spy.mockRestore();
  });
});

describe("formatDistanceRange", () => {
  it("keeps the kilometer caption on a metric device", () => {
    expect(
      formatDistanceRange(1, 300, {
        locale: "pt-BR",
        translate,
        unit: "kilometer",
      }),
    ).toBe(`1-300+${NBSP}km`);
  });
});
