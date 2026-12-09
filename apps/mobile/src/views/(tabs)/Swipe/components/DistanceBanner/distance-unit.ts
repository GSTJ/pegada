import { getLocales } from "expo-localization";

// TODO: replace with shared unit helper from #349 (`@/services/distance`).
// This is the same rule, kept local so the banner agrees with the Preferences
// slider and the card's chip once both land: miles for the US and the UK,
// kilometers for everyone else.

/** Distances are stored and sent to the API in kilometers. */
const KM_TO_MILES = 0.621371;

/** A regular space would let "5 km" break after the number. */
const NO_BREAK_SPACE = "\u00A0";

export type DistanceUnit = "kilometer" | "mile";

export type MeasurementSystem = "metric" | "uk" | "us" | null | undefined;

export const getDistanceUnit = (system: MeasurementSystem): DistanceUnit =>
  system === "us" || system === "uk" ? "mile" : "kilometer";

export const getDeviceDistanceUnit = (): DistanceUnit =>
  getDistanceUnit(getLocales()[0]?.measurementSystem);

export const kilometersToUnit = (km: number, unit: DistanceUnit) =>
  unit === "mile" ? km * KM_TO_MILES : km;

/**
 * A whole number, never below 1: "0 km away" reads as a bug, and a card that
 * is past the radius is not at the same spot.
 */
const toDisplayValue = (value: number) => Math.max(1, Math.round(value));

const formatNumber = (value: number, locale: string) => {
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
      value,
    );
  } catch {
    return String(value);
  }
};

/**
 * `Intl` first. A build that lacks `style: "unit"` either throws a RangeError
 * or prints the bare number, so the result has to contain a letter before it
 * is trusted.
 */
const formatWithIntlUnit = (
  value: number,
  unit: DistanceUnit,
  locale: string,
) => {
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

const FALLBACK_LABEL: Record<DistanceUnit, string> = {
  kilometer: "km",
  mile: "mi",
};

/**
 * `km` in, a string in the device's unit out, with the grouping of the
 * locale and a non-breaking space before the unit: "5 km", "9,973 km", "3 mi".
 */
export const formatBannerDistance = (
  km: number,
  {
    locale,
    unit = getDeviceDistanceUnit(),
  }: { locale: string; unit?: DistanceUnit },
) => {
  const value = toDisplayValue(kilometersToUnit(km, unit));
  const formatted = formatWithIntlUnit(value, unit, locale);

  if (formatted) return formatted.replace(/ /g, NO_BREAK_SPACE);

  return `${formatNumber(value, locale)}${NO_BREAK_SPACE}${FALLBACK_LABEL[unit]}`;
};
