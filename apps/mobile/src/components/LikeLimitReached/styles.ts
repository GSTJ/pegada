import { StyleSheet, withUnistyles } from "react-native-unistyles";

import * as ModalStyles from "@/components/DefaultModal/styles";
import { PressableArea } from "@/components/pressable-area";
import { CloseButton } from "@/views/UpgradeWall/styles";

export const styles = StyleSheet.create((theme) => ({
  pinnedCloseButton: {
    position: "absolute",
    top: 10,
    right: 10,
  },
  container: {
    gap: theme.spacing[2],
    paddingTop: theme.spacing[7],
  },
  header: {
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[1.5],
    width: "100%",
  },
  /** The way out that is not the paywall: quiet, but a full-height target. */
  waitButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    marginTop: theme.spacing[1],
    width: "100%",
  },
}));

/** `PressableArea` is not autoprocessed, so the sheet reaches it wrapped. */
export const WaitButton = withUnistyles(PressableArea);

export const PinnedCloseButton = withUnistyles(CloseButton);

export const Container = withUnistyles(ModalStyles.Container);
