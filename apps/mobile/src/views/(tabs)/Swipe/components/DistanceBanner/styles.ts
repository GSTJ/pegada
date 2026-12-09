import { StyleSheet, withUnistyles } from "react-native-unistyles";

import { PressableArea } from "@/components/pressable-area";

export const styles = StyleSheet.create((theme) => ({
  /** Spans the screen so the toast can center itself over the header. */
  container: {
    position: "absolute",
    right: theme.spacing[4],
    left: theme.spacing[4],
    zIndex: 20,
    alignItems: "center",
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    maxWidth: "100%",
    paddingTop: theme.spacing[1.5],
    paddingRight: theme.spacing[4],
    paddingBottom: theme.spacing[1.5],
    paddingLeft: theme.spacing[3],
    borderTopLeftRadius: theme.radii.lg,
    borderTopRightRadius: theme.radii.lg,
    borderBottomRightRadius: theme.radii.lg,
    borderBottomLeftRadius: theme.radii.lg,
    backgroundColor: theme.colors.surfaceElevated,
    borderTopWidth: theme.dark ? 1 : 0,
    borderRightWidth: theme.dark ? 1 : 0,
    borderBottomWidth: theme.dark ? 1 : 0,
    borderLeftWidth: theme.dark ? 1 : 0,
    borderColor: theme.elevated.border,
    shadowColor: theme.colors.black,
    shadowOpacity: theme.dark ? 0 : 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  copy: {
    flexShrink: 1,
  },
}));

/** `PressableArea` is not autoprocessed, so the sheet reaches it wrapped. */
export const DismissButton = withUnistyles(PressableArea);
