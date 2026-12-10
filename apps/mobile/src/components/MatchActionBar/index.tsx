import * as React from "react";

import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  ZoomOutDown,
} from "react-native-reanimated";

import { Text } from "@/components/text";

import {
  ActionItem,
  badgeStyles,
  ConfusedEmoji,
  Container,
  HeartEyesEmoji,
  ThinkingEmoji,
} from "./styles";

type MatchActionBarProps = React.ComponentProps<typeof Container> & {
  onNope: () => void;
  onYep: () => void;
  onMaybe: () => void;
  animated?: boolean;
  /**
   * A small count on the like button, e.g. free likes left. `label` is what a
   * screen reader hears for it.
   */
  likeBadge?: { count: number; label: string };
};

export const MatchActionBar: React.FC<MatchActionBarProps> = ({
  onNope,
  onYep,
  onMaybe,
  animated,
  likeBadge,
  ...props
}) => {
  const dislikeAnimation = animated ? FadeInDown.delay(300) : undefined;
  const maybeAnimation = animated ? FadeInDown.delay(350) : undefined;
  const likeAnimation = animated ? FadeInDown.delay(400) : undefined;

  return (
    <Container exiting={ZoomOutDown} {...props}>
      <Animated.View entering={dislikeAnimation}>
        <ActionItem testID="swipe-dislike" onPress={onNope}>
          <ConfusedEmoji />
        </ActionItem>
      </Animated.View>
      <Animated.View entering={maybeAnimation}>
        <ActionItem testID="swipe-maybe" onPress={onMaybe}>
          <ThinkingEmoji />
        </ActionItem>
      </Animated.View>
      <Animated.View entering={likeAnimation}>
        <ActionItem testID="swipe-like" onPress={onYep}>
          <HeartEyesEmoji />
        </ActionItem>
        {likeBadge ? (
          <Animated.View
            testID="likes-left-pill"
            accessible
            accessibilityLabel={likeBadge.label}
            entering={FadeIn.duration(180)}
            exiting={FadeOut.duration(120)}
            pointerEvents="none"
            style={badgeStyles.badge}
          >
            <Text fontSize="xxs" fontWeight="bold" color="white">
              {likeBadge.count}
            </Text>
          </Animated.View>
        ) : null}
      </Animated.View>
    </Container>
  );
};
