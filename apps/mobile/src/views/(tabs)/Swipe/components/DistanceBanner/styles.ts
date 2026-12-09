import { StyleSheet, withUnistyles } from "react-native-unistyles";

import { PressableArea } from "@/components/pressable-area";

export const styles = StyleSheet.create((theme) => ({
  container: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    position: "absolute",
    top: theme.spacing[2],
    right: theme.spacing[4],
    left: theme.spacing[4],
    zIndex: 10,
    paddingTop: theme.spacing[2],
    paddingRight: theme.spacing[2],
    paddingBottom: theme.spacing[2],
    paddingLeft: theme.spacing[3],
    borderTopLeftRadius: theme.radii.md,
    borderTopRightRadius: theme.radii.md,
    borderBottomRightRadius: theme.radii.md,
    borderBottomLeftRadius: theme.radii.md,
    backgroundColor: theme.colors.card,
  },
  message: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
  },
  /** A full 44pt target around a 10pt icon. */
  dismiss: {
    alignItems: "center",
    justifyContent: "center",
    width: 44,
    height: 44,
  },
}));

/** `PressableArea` is not autoprocessed, so the sheet reaches it wrapped. */
export const DismissButton = withUnistyles(PressableArea);
