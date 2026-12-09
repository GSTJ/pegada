import { StyleSheet, withUnistyles } from "react-native-unistyles";

import { PressableArea } from "@/components/pressable-area";

export const styles = StyleSheet.create((theme) => ({
  /**
   * A row of its own between the location header and the deck, not a layer on
   * top of the card: floating over the card put it on the bio, and the bio and
   * the action bar leave no free strip to float in.
   */
  wrapper: {
    alignSelf: "center",
    marginBottom: theme.spacing[2],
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
