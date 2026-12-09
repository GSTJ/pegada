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

const translate = (key: string, { value }: { value: string }) =>
  `${key}:${value}`;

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
    ).toBe("10 mi");
  });

  it("shows kilometers on a metric device, in Portuguese too", () => {
    expect(
      formatDistance(16, { locale: "pt-BR", translate, unit: "kilometer" }),
    ).toBe("16 km");
  });

  it("never rounds a nearby dog down to zero", () => {
    expect(
      formatDistance(0.2, { locale: "en-US", translate, unit: "kilometer" }),
    ).toBe("1 km");
  });

  it("uses the device unit when none is passed", () => {
    mockLocales[0] = { measurementSystem: "us" };

    expect(formatDistance(100, { locale: "en-US", translate })).toBe("62 mi");
  });

  it("falls back to the translated unit when Intl cannot print one", () => {
    const original = Intl.NumberFormat;

    // A Hermes build without `style: "unit"` throws a RangeError.
    jest.spyOn(Intl, "NumberFormat").mockImplementation(((
      locale: string,
      options?: Intl.NumberFormatOptions,
    ) => {
      if (options?.style === "unit") throw new RangeError("unit");

      return new original(locale, options);
    }) as unknown as typeof Intl.NumberFormat);

    expect(
      formatDistance(16, { locale: "en-US", translate, unit: "mile" }),
    ).toBe("distance.mi:10");
    expect(
      formatDistance(16, { locale: "en-US", translate, unit: "kilometer" }),
    ).toBe("distance.km:16");

    jest.restoreAllMocks();
  });

  it("falls back when Intl prints the bare number", () => {
    const original = Intl.NumberFormat;

    jest.spyOn(Intl, "NumberFormat").mockImplementation(
      ((locale: string, options?: Intl.NumberFormatOptions) =>
        new original(locale, {
          ...options,
          style: "decimal",
        })) as unknown as typeof Intl.NumberFormat,
    );

    expect(
      formatDistance(16, { locale: "en-US", translate, unit: "kilometer" }),
    ).toBe("distance.km:16");

    jest.restoreAllMocks();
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
    ).toBe("1-300+ km");
  });

  it("converts the whole range on a miles device", () => {
    // 300 km is 186.4 mi.
    expect(
      formatDistanceRange(1, 300, {
        locale: "en-US",
        translate,
        unit: "mile",
      }),
    ).toBe("1-186+ mi");
  });
});
