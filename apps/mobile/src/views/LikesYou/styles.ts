import { LinearGradient } from "expo-linear-gradient";

import { SafeAreaView } from "react-native-safe-area-context";
import { StyleSheet, withUnistyles } from "react-native-unistyles";

import { Image } from "@/components/image";
import { absoluteFill } from "@/components/MainCard/styles";
import { PressableArea } from "@/components/pressable-area";

/** Two tiles a row, in the locked state and the grid alike. */
export const COLUMNS = 2;

const TILE_ASPECT_RATIO = 3 / 4;

const ThemedImage = withUnistyles(Image);
const ThemedPressableArea = withUnistyles(PressableArea);

/** Keeps every state of the tab (loading, empty, locked, grid) below the status bar. */
export const Screen = withUnistyles(SafeAreaView);

export const Scrim = withUnistyles(LinearGradient);
export const Picture = ThemedImage;
export const Pressable = ThemedPressableArea;

export const styles = StyleSheet.create((theme) => ({
  container: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    backgroundColor: theme.colors.background,
  },
  content: {
    paddingHorizontal: theme.spacing[3],
    paddingTop: theme.spacing[4],
    paddingBottom: theme.spacing[6],
    gap: theme.spacing[4],
  },
  gridContent: {
    paddingHorizontal: theme.spacing[3],
    paddingTop: theme.spacing[4],
    paddingBottom: theme.spacing[6],
  },
  gridHeader: {
    paddingBottom: theme.spacing[3],
  },
  header: {
    paddingHorizontal: theme.spacing[1],
    gap: theme.spacing[1],
  },
  headline: {
    textAlign: "left",
  },
  description: {
    textAlign: "left",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  // Gutters live on each tile rather than as a `gap`, so a lone tile on the
  // last row still takes half the width instead of stretching across it.
  slot: {
    width: "50%",
    padding: theme.spacing[1],
  },
  tile: {
    width: "100%",
    aspectRatio: TILE_ASPECT_RATIO,
    borderRadius: theme.radii.md,
    overflow: "hidden",
    backgroundColor: theme.colors.border,
  },
  picture: {
    ...absoluteFill,
  },
  lockedOverlay: {
    ...absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.18)",
  },
  scrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "55%",
  },
  cardFooter: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: theme.spacing[2],
    gap: theme.spacing[1],
  },
  cardName: {
    flexShrink: 1,
    color: theme.colors.white,
  },
  cardActions: {
    flexDirection: "row",
    gap: theme.spacing[1],
  },
  action: {
    width: 40,
    height: 40,
    borderRadius: theme.radii.round,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.92)",
  },
  actionEmoji: {
    width: 26,
    height: 26,
  },
  cta: {
    marginTop: theme.spacing[2],
  },
  emptyRoot: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing[12],
    paddingBottom: theme.spacing[12],
    gap: theme.spacing[4],
  },
  emptyText: {
    gap: theme.spacing[2],
  },
  emptyTitle: {
    textAlign: "center",
  },
  emptyDescription: {
    textAlign: "center",
    letterSpacing: 0.5,
  },
  footerLoader: {
    paddingVertical: theme.spacing[4],
  },
}));
