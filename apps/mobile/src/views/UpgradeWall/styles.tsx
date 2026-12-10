import type { PressableProps, StyleProp, ViewStyle } from "react-native";

import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";

import Color from "color";
import { StyleSheet, withUnistyles } from "react-native-unistyles";

import Close from "@/assets/images/Close.svg";
import { BlurView } from "@/components/blur-view";
import { PressableArea } from "@/components/pressable-area";
import { Text } from "@/components/text";

const ThemedPressableArea = withUnistyles(PressableArea);

/** `Pressable` also accepts a style callback; composing needs a plain style. */
type CloseButtonProps = { style?: StyleProp<ViewStyle> } & Omit<
  PressableProps,
  "style"
>;

/**
 * Stays a component: `LikeLimitReached` pins the same button to the corner of
 * its modal with `withUnistyles(CloseButton)`, so the round background has to
 * travel with the element rather than sit in this module's sheet alone.
 */
export const CloseButton = ({ style, ...props }: CloseButtonProps) => (
  <ThemedPressableArea
    {...props}
    accessible
    style={[styles.closeButton, style]}
  />
);

/**
 * Stays a blur even though its fill is nearly opaque: the bar fades in with
 * the scroll and can come to rest half faded on a short paywall, and the blur
 * is what keeps the copy behind it from showing through as ghost text.
 */
export const Header = withUnistyles(BlurView);

/**
 * The tone the dark blur actually renders over the black sheet (sampled), so
 * the fade under the bar starts from the bar and not from a darker black.
 */
const DARK_BAR_TONE = "hsl(0, 0%, 8.5%)";

export const HeroImage = withUnistyles(Image);

export const Title = Text;

export const Subtitle = Text;

export const CancelAnytime = Text;

export const CloseIcon = withUnistyles(Close, (theme) => ({
  width: 10,
  height: 10,
  fill: theme.colors.text,
}));

export const CollapsedBarEdge = withUnistyles(LinearGradient, (theme) => {
  const tone = theme.dark ? DARK_BAR_TONE : theme.colors.background;

  return {
    colors: [
      new Color(tone).alpha(0.92).string(),
      new Color(tone).alpha(0).string(),
    ] as const,
  };
});

export const GradientEffect = withUnistyles(LinearGradient, () => ({
  start: { x: 0, y: 0 },
  end: { x: 1, y: 0 },
  colors: ["#ffffff00", "#ffffff85", "#ffffff00"] as const,
}));

export const styles = StyleSheet.create((theme) => ({
  container: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    backgroundColor: theme.colors.background,
  },
  content: {
    paddingTop: theme.spacing[4],
    paddingRight: theme.spacing[4],
    paddingBottom: theme.spacing[4],
    paddingLeft: theme.spacing[4],
  },
  /** The bar that fades in behind the close button once the hero is gone. */
  collapsedBar: {
    position: "absolute",
    top: 0,
    width: "100%",
    zIndex: 5,
  },
  collapsedBarFill: {
    flexGrow: 1,
    // Chrome, not a window: at the blur's default half alpha the pink
    // "Save" ribbon scrolling under the bar bled through as a pink band.
    backgroundColor: new Color(theme.colors.background).alpha(0.92).string(),
  },
  /**
   * A soft edge instead of a hairline: whatever is half under the bar (the
   * ribbon, most often) fades out rather than showing as a cut sliver.
   */
  collapsedBarEdge: {
    position: "absolute",
    top: "100%",
    left: 0,
    right: 0,
    height: theme.spacing[6],
  },
  /**
   * Pins the close button inside the hero's top-right corner: the hero starts
   * two spacing[4] paddings down and in, the button sits spacing[2] inside it.
   */
  closeRow: {
    position: "absolute",
    right: theme.spacing[6],
    zIndex: 10,
  },
  closeButton: {
    height: theme.spacing[8],
    width: theme.spacing[8],
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: new Color(theme.colors.text).alpha(0.05).toString(),
    borderTopLeftRadius: theme.radii.round,
    borderTopRightRadius: theme.radii.round,
    borderBottomRightRadius: theme.radii.round,
    borderBottomLeftRadius: theme.radii.round,
  },
  /** Opaque enough to read over the hero and whatever scrolls under it. */
  closeOnHero: {
    backgroundColor: new Color(theme.colors.surfaceElevated)
      .alpha(0.85)
      .toString(),
  },
  heroImage: {
    height: 200,
    borderTopLeftRadius: theme.radii.xl,
    borderBottomRightRadius: theme.radii.xl,
  },
  /** Same measure as the subtitle, so a long headline breaks in two even lines. */
  title: {
    textAlign: "center",
    maxWidth: 300,
    alignSelf: "center",
  },
  subtitle: {
    color: theme.colors.subtitle,
    textAlign: "center",
    maxWidth: 300,
    alignSelf: "center",
  },
  cancelAnytime: {
    textAlign: "center",
  },
  footer: {
    gap: theme.spacing[2],
    paddingTop: theme.spacing[3],
  },
  gradientEffect: {
    position: "absolute",
    top: 0,
    height: 2,
    width: "100%",
  },
}));
