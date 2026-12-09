import type { SwipeDog } from "@/store/reducers/dogs/swipe";
import type { SharedValue } from "react-native-reanimated";

import * as React from "react";

import {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";

import { ACTION_OFFSET } from "@/constants";

import LikeFeedback from "./components/LikeFeedback";
import MaybeFeedback from "./components/MaybeFeedback";
import NopeFeedback from "./components/NopeFeedback";
import { AbsolutePosition, Container, StyledMainCard } from "./styles";

type FeedbackCardProps = {
  dog: SwipeDog;
  translation: {
    x: SharedValue<number>;
    y: SharedValue<number>;
  };
  isFirst: boolean;
  /** Hides the card's own distance chip while the deck's banner states it. */
  hideDistance?: boolean;
};

const FeedbackCard: React.FC<FeedbackCardProps> = ({
  dog,
  translation,
  isFirst,
  hideDistance,
}) => {
  const likeOpacity = useAnimatedStyle(() => {
    "worklet";
    return {
      opacity: interpolate(
        translation.x.value,
        [10, ACTION_OFFSET],
        [0, 1],
        Extrapolation.CLAMP,
      ),
    };
  });

  const nopeOpacity = useAnimatedStyle(() => {
    "worklet";
    return {
      opacity: interpolate(
        translation.x.value,
        [-ACTION_OFFSET, -10],
        [1, 0],
        Extrapolation.CLAMP,
      ),
    };
  });

  const maybeOpacity = useAnimatedStyle(() => {
    "worklet";
    return {
      opacity: interpolate(
        translation.y.value,
        [-ACTION_OFFSET, -10],
        [1, 0],
        Extrapolation.CLAMP,
      ),
    };
  });

  return (
    <Container isFirst={isFirst}>
      <AbsolutePosition pointerEvents="auto">
        <StyledMainCard
          dog={dog}
          isTopCard={isFirst}
          hideDistance={hideDistance}
        />
      </AbsolutePosition>
      <AbsolutePosition style={maybeOpacity}>
        <MaybeFeedback />
      </AbsolutePosition>
      <AbsolutePosition style={nopeOpacity}>
        <NopeFeedback />
      </AbsolutePosition>
      <AbsolutePosition style={likeOpacity}>
        <LikeFeedback />
      </AbsolutePosition>
    </Container>
  );
};

export default FeedbackCard;
