import { getLocales } from "expo-localization";

/** Distances are stored and sent to the API in kilometers. */
const KM_TO_MILES = 0.621371;

export type DistanceUnit = "kilometer" | "mile";

export type MeasurementSystem = "metric" | "uk" | "us" | null | undefined;

/** Prints a number with its unit label, e.g. "{{value}} km". */
export type DistanceTranslate = (
  key: "distance.km" | "distance.mi",
  options: { value: string },
) => string;

/**
 * Miles for the US and the UK (whose roads are in miles), kilometers for
 * everyone else, including a device that reports no system at all.
 */
export const getDistanceUnit = (system: MeasurementSystem): DistanceUnit =>
  system === "us" || system === "uk" ? "mile" : "kilometer";

export const getDeviceDistanceUnit = (): DistanceUnit =>
  getDistanceUnit(getLocales()[0]?.measurementSystem);

export const kilometersToUnit = (km: number, unit: DistanceUnit) =>
  unit === "mile" ? km * KM_TO_MILES : km;

/**
 * A whole number, never below 1: "0 km away" reads as a bug, and the nearest
 * card is a short walk, not the same spot.
 */
const toDisplayValue = (value: number) => Math.max(1, Math.round(value));

const unitKey = (unit: DistanceUnit) =>
  unit === "mile" ? "distance.mi" : "distance.km";

const formatNumber = (value: number, locale: string) => {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
      value,
    );
  } catch {
    return String(value);
  }
};

const formatKilometers = (km: number, unit: DistanceUnit, locale: string) =>
  formatNumber(toDisplayValue(kilometersToUnit(km, unit)), locale);

type FormatOptions = {
  locale: string;
  translate: DistanceTranslate;
  unit?: DistanceUnit;
};

/**
 * `km` in, a string in the device's unit out: "5 mi" or "8 km".
 *
 * The number goes through `Intl` and the unit through i18n. Never
 * `style: "unit"`: on iOS, Hermes prints it with a measurement formatter that
 * converts to the language's own unit and drops `maximumFractionDigits`, so
 * 300 km on a metric device with English selected came out as "186.411mi".
 */
export const formatDistance = (
  km: number,
  { locale, translate, unit = getDeviceDistanceUnit() }: FormatOptions,
) =>
  translate(unitKey(unit), { value: formatKilometers(km, unit, locale) });

/**
 * The preference slider's "1-300+ km" caption, in the device's unit. The
 * slider itself stays in kilometers; only the caption is converted.
 */
export const formatDistanceRange = (
  minKm: number,
  maxKm: number,
  { locale, translate, unit = getDeviceDistanceUnit() }: FormatOptions,
) => {
  const min = formatKilometers(minKm, unit, locale);
  const max = formatKilometers(maxKm, unit, locale);

  return translate(unitKey(unit), { value: `${min}-${max}+` });
};
