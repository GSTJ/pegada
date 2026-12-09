import type { SwipeDog } from "@/store/reducers/dogs/swipe";

import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";

import Location from "@/assets/images/Location.svg";

import { Container, DistanceText, styles } from "./styles";

type DistanceProps = {
  dog: SwipeDog;
  /**
   * A few words after the distance, inside the same chip: the deck uses it to
   * say a card is past the person's radius ("6 km · past your radius").
   */
  note?: string;
};

// TODO: Use i18n properly
const formatDistance = (distance: number, locale: string) => {
  // Countries that use miles instead of kilometers
  const countriesUsingMiles = ["US", "GB", "LR", "MM"]; // United States, United Kingdom, Liberia, Myanmar
  const usesMiles = countriesUsingMiles.some((countryCode) =>
    locale.includes(countryCode),
  );

  const unit = usesMiles ? " miles" : "km";
  const conversionFactor = 0.621371; // conversion factor from km to miles

  // Convert distance to miles if necessary
  const convertedDistance = usesMiles ? distance * conversionFactor : distance;

  return (
    new Intl.NumberFormat(locale, {
      style: "decimal",
      maximumFractionDigits: 1,
    }).format(convertedDistance) + unit
  );
};

const Distance: React.FC<DistanceProps> = ({ dog, note }) => {
  const [_t, i18n] = useTranslation();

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
          {formatDistance(dog.distance ?? 0, i18n.language)}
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
