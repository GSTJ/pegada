import { Platform } from "react-native";

import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * How much of the bottom of a tab screen the tab bar covers, so content can
 * end above it and scroll views can scroll fully past it.
 *
 * iOS: the native tab bar floats over the screen, and each tab gets its own
 * safe-area provider whose bottom inset already includes the bar (plus the
 * home indicator). The tabs opt out of the automatic inset (see the tabs
 * layout), so this is the one place that inset is applied.
 *
 * Android: the bottom navigation sits below the content and the tab content is
 * already wrapped in a bottom safe area, so there is nothing left to clear.
 *
 * Only meaningful inside a tab screen. Anywhere else it is just the plain
 * bottom safe area on iOS.
 */
export const useTabBarInset = () => {
  const insets = useSafeAreaInsets();

  return Platform.OS === "ios" ? insets.bottom : 0;
};
