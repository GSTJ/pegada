import type { SwipeDog } from "@/store/reducers/dogs/swipe";

import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";

import Location from "@/assets/images/Location.svg";
import { formatDistance } from "@/services/distance";

import { Container, DistanceText, styles } from "./styles";

type DistanceProps = {
  dog: SwipeDog;
  /** Keeps the slot, so nothing under it moves, but draws no chip. */
  hidden?: boolean;
};

const Distance: React.FC<DistanceProps> = ({ dog, hidden = false }) => {
  const { t, i18n } = useTranslation();

  if (hidden || dog.distance === null || dog.distance === undefined) {
    return (
      <Container style={styles.container}>
        <View />
      </Container>
    );
  }

  return (
    <Container style={styles.container}>
      <View style={styles.content}>
        <Location width={14} height={14} fill="#fff" />
        <DistanceText
          style={styles.distanceText}
          fontWeight="semibold"
          fontSize="sm"
        >
          {formatDistance(dog.distance ?? 0, {
            locale: i18n.language,
            translate: t,
          })}
        </DistanceText>
      </View>
    </Container>
  );
};

export default Distance;
