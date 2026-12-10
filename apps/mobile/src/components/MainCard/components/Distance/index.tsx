import type { SwipeDog } from "@/store/reducers/dogs/swipe";

import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";

import Location from "@/assets/images/Location.svg";
import { formatDistance } from "@/services/distance";

import { Container, DistanceText, styles } from "./styles";

type DistanceProps = {
  dog: SwipeDog;
  /**
   * A few words after the distance, inside the same chip: the deck uses it to
   * say a card is past the person's radius ("6 km · past your radius").
   */
  note?: string;
};

const Distance: React.FC<DistanceProps> = ({ dog, note }) => {
  const { t, i18n } = useTranslation();

  if (dog.distance === null || dog.distance === undefined) {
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
          {note ? (
            <DistanceText style={styles.note} fontWeight="medium" fontSize="sm">
              {` · ${note}`}
            </DistanceText>
          ) : null}
        </DistanceText>
      </View>
    </Container>
  );
};

export default Distance;
