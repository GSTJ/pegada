import { TextInput } from "react-native";

import { LinearGradient } from "expo-linear-gradient";

import Color from "color";
import { StyleSheet, withUnistyles } from "react-native-unistyles";

import { BlurView } from "@/components/blur-view";

export const styles = StyleSheet.create((theme) => ({
  input: {
    borderTopLeftRadius: theme.radii.md,
    borderTopRightRadius: theme.radii.md,
    borderBottomRightRadius: theme.radii.md,
    borderBottomLeftRadius: theme.radii.md,
    paddingTop: theme.spacing[2],
    paddingRight: theme.spacing[4],
    paddingBottom: theme.spacing[2],
    paddingLeft: theme.spacing[4],
    backgroundColor: theme.colors.card,
    borderWidth: theme.stroke.sm,
    borderColor: theme.colors.border,
    color: theme.colors.text,
    fontFamily: theme.typography.fontFamily.regular,
    fontSize: theme.typography.sizes.md.size,
  },
  container: {
    paddingTop: 0,
    paddingRight: theme.spacing[2],
    paddingBottom: 0,
    paddingLeft: theme.spacing[2],
    borderTopColor: theme.colors.border,
    borderTopWidth: theme.stroke.sm,
    justifyContent: "center",
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
  },
  /** iOS 26: no rule and no blur, the glass field floats on its own. */
  glassContainer: {
    borderTopWidth: 0,
  },
  glassField: {
    borderTopLeftRadius: theme.radii.md,
    borderTopRightRadius: theme.radii.md,
    borderBottomRightRadius: theme.radii.md,
    borderBottomLeftRadius: theme.radii.md,
  },
  glassInput: {
    backgroundColor: "transparent",
    borderWidth: 0,
  },
}));

/**
 * The fade under the glass composer: clear at the top, close to the screen
 * color by the home indicator, the way iOS 26 softens a scroll edge.
 */
export const ScrollEdge = withUnistyles(LinearGradient, (theme) => ({
  colors: [
    new Color(theme.colors.background).alpha(0).string(),
    new Color(theme.colors.background).alpha(0.85).string(),
  ] as const,
  locations: [0, 0.7] as const,
}));

export const Input = withUnistyles(TextInput, (theme) => ({
  placeholderTextColor: theme.colors.placeholder,
  selectionColor: theme.colors.primary,
}));

export const Container = withUnistyles(BlurView);
