import type { RouterOutputs } from "@/contexts/trpc-provider";

import { useEffect } from "react";
import * as React from "react";
import { useWindowDimensions, View } from "react-native";

import {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import {
  DefaultLoadingComponent,
  NetworkBoundary,
} from "@/components/NetworkBoundary";
import { api } from "@/contexts/trpc-provider";

import {
  HeartEyesEmoji,
  HeartEyesEmojiStandalone,
  RotatedImageLeft,
  RotatedImageRight,
  styles,
} from "./styles";

type AnimatedCardsProps = {
  matchDog?: RouterOutputs["dog"]["get"];
};

const ROTATE_Z = 18;

/**
 * The tallest pair that still leaves the caption, both buttons and the upsell
 * link on screen without scrolling. 325 fit before the upsell link existed;
 * on a 6.3" phone it now pushed the caption off the bottom.
 */
const getCardHeight = (windowHeight: number) => {
  if (windowHeight < 800) return 200;
  if (windowHeight < 900) return 290;
  return 325;
};

const AnimatedCards: React.FC<AnimatedCardsProps> = ({ matchDog }) => {
  const rotateZ = useSharedValue(0);

  const [myDog] = api.myDog.get.useSuspenseQuery(undefined, {
    refetchOnMount: false,
  });

  const windowDimensions = useWindowDimensions();
  const CARD_HEIGHT = getCardHeight(windowDimensions.height);

  useEffect(() => {
    rotateZ.value = withDelay(500, withTiming(ROTATE_Z, { duration: 500 }));
  }, [rotateZ]);

  const rotatedImageLeftStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      transform: [
        { translateY: CARD_HEIGHT / 2 },
        { rotateZ: `${rotateZ.value}deg` },
        { translateY: -CARD_HEIGHT / 2 },
      ],
    };
  });

  const rotatedImageRightStyle = useAnimatedStyle(() => {
    "worklet";
    return {
      transform: [
        { translateY: CARD_HEIGHT / 2 },
        { rotateZ: `${-rotateZ.value}deg` },
        { translateY: -CARD_HEIGHT / 2 },
      ],
    };
  });

  return (
    <View style={styles.cardsColumn}>
      <View>
        <RotatedImageRight
          source={{
            uri: myDog?.images[0]?.url,
            blurhash: myDog?.images[0]?.blurhash ?? undefined,
          }}
          style={[
            rotatedImageLeftStyle,
            { height: CARD_HEIGHT, width: CARD_HEIGHT / 1.5 },
          ]}
        />
        <RotatedImageLeft
          source={{
            uri: matchDog?.images[0]?.url,
            blurhash: matchDog?.images[0]?.blurhash ?? undefined,
          }}
          style={[
            rotatedImageRightStyle,
            { height: CARD_HEIGHT, width: CARD_HEIGHT / 1.5 },
          ]}
        />
      </View>
      <View style={styles.heartEyesContainer}>
        <HeartEyesEmoji
          style={styles.heartEyesEmoji}
          source={require("@/assets/images/HeartEyesEmoji.webp")}
        />
      </View>
    </View>
  );
};

const AnimatedCardsErrorFallback = () => (
  <HeartEyesEmojiStandalone
    style={styles.heartEyesEmojiStandalone}
    source={require("@/assets/images/HeartEyesEmoji.webp")}
  />
);

const AnimatedCardsLoading = () => (
  <View style={styles.loadingBox}>
    <DefaultLoadingComponent />
  </View>
);

const AnimatedCardsBoundary = ({ matchDog }: AnimatedCardsProps) => (
  <NetworkBoundary
    suspenseFallback={<AnimatedCardsLoading />}
    errorFallback={AnimatedCardsErrorFallback}
  >
    <AnimatedCards matchDog={matchDog} />
  </NetworkBoundary>
);

export default AnimatedCardsBoundary;
