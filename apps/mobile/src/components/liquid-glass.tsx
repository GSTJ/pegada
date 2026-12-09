import type { GlassViewProps } from "expo-glass-effect";

import { Platform } from "react-native";

import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";

import { useUnistyles } from "react-native-unistyles";

/**
 * Liquid Glass ships with iOS 26 and only renders when the binary was built
 * against that SDK. Everywhere else (Android, older iOS) callers keep the
 * blur or solid surface they had before.
 */
export const hasLiquidGlass = Platform.OS === "ios" && isLiquidGlassAvailable();

/**
 * A `GlassView` that follows the app's theme rather than the system's: the
 * person can force light or dark in Profile, and glass left on `auto` would
 * render in the system appearance instead.
 *
 * Only for controls that float over content (a button, a composer), never
 * for content itself or full-width bars, and never inside a parent that
 * animates opacity: glass stops rendering below full opacity.
 */
export const LiquidGlass = (props: GlassViewProps) => {
  const { theme } = useUnistyles();

  return <GlassView colorScheme={theme.dark ? "dark" : "light"} {...props} />;
};
