import { LinearGradient } from "expo-linear-gradient";

import Color from "color";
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

/** The front card of the locked stack: the brand pink, lit from one corner. */
export const LockedCardGradient = withUnistyles(LinearGradient, (theme) => ({
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
  colors: [
    new Color(theme.colors.primary).lighten(0.12).toString(),
    theme.colors.primary,
  ] as const,
}));

const LOCKED_CARD_WIDTH = 132;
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
  scrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "55%",
  },
  /**
   * The name gets its own line above the two answers. Sharing a row with two
   * 40pt buttons left it ~80pt on a phone, so every name ended in "...".
   * Pass sits left and like right, the same sides as on the deck.
   */
  cardFooter: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: theme.spacing[2],
    paddingTop: 0,
    gap: theme.spacing[2],
  },
  cardName: {
    color: theme.colors.white,
    paddingHorizontal: theme.spacing[1],
  },
  cardActions: {
    flexDirection: "row",
    justifyContent: "space-between",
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
  lockedContent: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing[6],
    paddingTop: theme.spacing[6],
    paddingBottom: theme.spacing[10],
    gap: theme.spacing[6],
  },
  stack: {
    width: "100%",
    height: LOCKED_CARD_WIDTH / TILE_ASPECT_RATIO + theme.spacing[6],
    alignItems: "center",
    justifyContent: "center",
  },
  stackCard: {
    position: "absolute",
    width: LOCKED_CARD_WIDTH,
    aspectRatio: TILE_ASPECT_RATIO,
    borderRadius: theme.radii.lg,
  },
  stackCardBack: {
    backgroundColor: new Color(theme.colors.primary)
      .alpha(theme.dark ? 0.3 : 0.2)
      .toString(),
    borderWidth: theme.stroke.sm,
    borderColor: new Color(theme.colors.primary).alpha(0.22).toString(),
  },
  stackCardFront: {
    shadowColor: theme.colors.primary,
    shadowOpacity: theme.dark ? 0 : 0.3,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
  },
  stackGradient: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radii.lg,
    overflow: "hidden",
  },
  stackBadge: {
    position: "absolute",
    top: theme.spacing[2.5],
    right: theme.spacing[2.5],
    minWidth: 28,
    height: 28,
    paddingHorizontal: theme.spacing[2],
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radii.round,
    backgroundColor: theme.colors.white,
  },
  lockedText: {
    gap: theme.spacing[2],
    alignItems: "center",
  },
  lockedHeadline: {
    textAlign: "center",
  },
  lockedDescription: {
    textAlign: "center",
    maxWidth: 300,
  },
  lockedCta: {
    alignSelf: "stretch",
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
