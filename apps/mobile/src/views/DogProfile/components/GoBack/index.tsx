import * as React from "react";
import { StyleSheet } from "react-native";

import { useTranslation } from "react-i18next";
import { useUnistyles } from "react-native-unistyles";

import ArrowDown from "@/assets/images/ArrowDown.svg";
import Glassmorphism from "@/components/Glassmorphism";
import { hasLiquidGlass, LiquidGlass } from "@/components/liquid-glass";

import {
  BACK_CONTAINER_SIZE,
  Container,
  Content,
  GlassContainer,
} from "./styles";

const GoBack = (props: React.ComponentProps<typeof Container>) => {
  const { theme } = useUnistyles();
  const { t } = useTranslation();
  // It was a bare arrow to VoiceOver before: no role, no name.
  const a11y = {
    accessibilityRole: "button" as const,
    accessibilityLabel: t("common.back"),
  };

  const arrow = (
    <Content>
      <ArrowDown fill={theme.colors.primary} />
    </Content>
  );

  // iOS 26: a glass button sitting on the seam between the photo and the
  // sheet. Glass draws its own rim, so the hairline border goes.
  if (hasLiquidGlass) {
    return (
      <GlassContainer {...a11y} {...props}>
        <LiquidGlass isInteractive style={glassStyles.glass}>
          {arrow}
        </LiquidGlass>
      </GlassContainer>
    );
  }

  return (
    <Container {...a11y} {...props}>
      <Glassmorphism>{arrow}</Glassmorphism>
    </Container>
  );
};

const glassStyles = StyleSheet.create({
  glass: {
    borderRadius: BACK_CONTAINER_SIZE / 2,
  },
});

export default GoBack;
