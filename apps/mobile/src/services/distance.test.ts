const mockLocales: { measurementSystem: string | null }[] = [
  { measurementSystem: "metric" },
];

jest.mock<Record<string, unknown>>("expo-localization", () => ({
  getLocales: () => mockLocales,
}));

import {
  formatDistance,
  formatDistanceRange,
  getDeviceDistanceUnit,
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
    [undefined, "kilometer"],
  ] as const)("%p -> %p", (system, unit) => {
    expect(getDistanceUnit(system)).toBe(unit);
  });

  it("reads the device's measurement system", () => {
    mockLocales[0] = { measurementSystem: "us" };
    expect(getDeviceDistanceUnit()).toBe("mile");

    mockLocales[0] = { measurementSystem: "metric" };
    expect(getDeviceDistanceUnit()).toBe("kilometer");
  });
});

describe("formatDistance", () => {
  it("shows miles on a US device, converted from kilometers", () => {
    // 16 km is 9.94 mi.
    expect(
      formatDistance(16, { locale: "en-US", translate, unit: "mile" }),
    ).toBe(`10${NBSP}mi`);
  });

  it("shows kilometers on a metric device, in Portuguese too", () => {
    expect(
      formatDistance(16, { locale: "pt-BR", translate, unit: "kilometer" }),
    ).toBe(`16${NBSP}km`);
  });

  it("keeps kilometers for English on a metric device", () => {
    expect(
      formatDistance(300, { locale: "en-US", translate, unit: "kilometer" }),
    ).toBe(`300${NBSP}km`);
  });

  it("groups thousands for the locale", () => {
    expect(
      formatDistance(9973, { locale: "pt-BR", translate, unit: "kilometer" }),
    ).toBe(`9.973${NBSP}km`);
  });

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

  it("converts the whole range on a miles device", () => {
    // 300 km is 186.4 mi.
    expect(
      formatDistanceRange(1, 300, {
        locale: "en-US",
        translate,
        unit: "mile",
      }),
    ).toBe(`1-186+${NBSP}mi`);
  });
});
