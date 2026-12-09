import { StyleSheet, withUnistyles } from "react-native-unistyles";

import { PressableArea } from "@/components/pressable-area";

/**
 * Clears the action bar, which is 75pt of buttons sitting 24pt off the bottom,
 * with a little air between them.
 */
const ABOVE_ACTION_BAR = 112;

export const styles = StyleSheet.create((theme) => ({
  wrapper: {
    position: "absolute",
    bottom: ABOVE_ACTION_BAR,
    alignSelf: "center",
    zIndex: 10,
    elevation: 10,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 32,
    paddingTop: theme.spacing[1.5],
    paddingRight: theme.spacing[3],
    paddingBottom: theme.spacing[1.5],
    paddingLeft: theme.spacing[3],
    borderTopLeftRadius: theme.radii.round,
    borderTopRightRadius: theme.radii.round,
    borderBottomRightRadius: theme.radii.round,
    borderBottomLeftRadius: theme.radii.round,
    backgroundColor: theme.colors.surfaceElevated,
    shadowColor: theme.colors.black,
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  /** Three or fewer: the same pill, in the brand colour. */
  pillUrgent: {
    backgroundColor: theme.colors.primary,
  },
}));

/** `PressableArea` is not autoprocessed, so the sheet reaches it wrapped. */
export const PillPressable = withUnistyles(PressableArea);
