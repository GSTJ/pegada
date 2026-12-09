import { getLocales } from "expo-localization";

/** Distances are stored and sent to the API in kilometers. */
const KM_TO_MILES = 0.621371;

export type DistanceUnit = "kilometer" | "mile";

export type MeasurementSystem = "metric" | "uk" | "us" | null | undefined;

/** `translate` is only called when `Intl` cannot print a unit by itself. */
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

const fallbackKey = (unit: DistanceUnit) =>
  unit === "mile" ? "distance.mi" : "distance.km";

/**
 * `Intl` first. Hermes ships `style: "unit"` on current builds, but a build
 * that lacks it either throws a RangeError or prints the bare number, so the
 * result has to contain something besides digits before it is trusted.
 */
const formatWithIntl = (value: number, unit: DistanceUnit, locale: string) => {
  try {
    const formatted = new Intl.NumberFormat(locale, {
      style: "unit",
      unit,
      unitDisplay: "short",
      maximumFractionDigits: 0,
    }).format(value);

    return /\p{L}/u.test(formatted) ? formatted : undefined;
  } catch {
    return undefined;
  }
};

const formatNumber = (value: number, locale: string) => {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
      value,
    );
  } catch {
    return String(value);
  }
};

type FormatOptions = {
  locale: string;
  translate: DistanceTranslate;
  unit?: DistanceUnit;
};

/** `km` in, a string in the device's unit out: "5 mi" or "8 km". */
export const formatDistance = (
  km: number,
  { locale, translate, unit = getDeviceDistanceUnit() }: FormatOptions,
) => {
  const value = toDisplayValue(kilometersToUnit(km, unit));

  return (
    formatWithIntl(value, unit, locale) ??
    translate(fallbackKey(unit), { value: formatNumber(value, locale) })
  );
};

/**
 * The preference slider's "1-300+ km" caption, in the device's unit. The
 * slider itself stays in kilometers; only the caption is converted.
 */
export const formatDistanceRange = (
  minKm: number,
  maxKm: number,
  { locale, translate, unit = getDeviceDistanceUnit() }: FormatOptions,
) => {
  const min = toDisplayValue(kilometersToUnit(minKm, unit));
  const max = toDisplayValue(kilometersToUnit(maxKm, unit));

  // Print the upper bound with its unit, then splice the lower bound in front,
  // so the unit label comes out of one place whatever the locale calls it.
  const upper = formatDistance(maxKm, { locale, translate, unit });
  const maxText = formatNumber(max, locale);
  const rest = upper.replace(maxText, "").trim();

  return `${formatNumber(min, locale)}-${maxText}+${rest ? ` ${rest}` : ""}`;
};
