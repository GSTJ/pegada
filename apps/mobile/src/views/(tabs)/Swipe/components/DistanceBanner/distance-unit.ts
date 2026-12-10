import type { DistanceUnit } from "@/services/distance";

import {
  getDeviceDistanceUnit,
  getDistanceUnit,
  kilometersToUnit,
} from "@/services/distance";

// The unit rule (miles for the US and the UK, kilometers for everyone else)
// lives in `@/services/distance`, shared with the card's chip and the
// Preferences slider. This file only adds the banner's own formatting.
export { getDeviceDistanceUnit, getDistanceUnit, kilometersToUnit };
export type { DistanceUnit, MeasurementSystem } from "@/services/distance";

/** A regular space would let "5 km" break after the number. */
const NO_BREAK_SPACE = "\u00A0";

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

const UNIT_LABEL: Record<DistanceUnit, string> = {
  kilometer: "km",
  mile: "mi",
};

/**
 * `km` in, a string in the device's unit out, with the grouping of the
 * locale and a non-breaking space before the unit: "5 km", "9,973 km", "3 mi".
 *
 * Never `Intl` with `style: "unit"`: on iOS, Hermes prints it with a
 * measurement formatter that converts to the language's own unit and drops
 * `maximumFractionDigits`, so 300 km with English selected became "186.411mi".
 */
export const formatBannerDistance = (
  km: number,
  {
    locale,
    unit = getDeviceDistanceUnit(),
  }: { locale: string; unit?: DistanceUnit },
) => {
  const value = toDisplayValue(kilometersToUnit(km, unit));

  return `${formatNumber(value, locale)}${NO_BREAK_SPACE}${UNIT_LABEL[unit]}`;
};
