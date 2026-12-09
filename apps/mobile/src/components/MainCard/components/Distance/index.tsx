import type { SwipeDog } from "@/store/reducers/dogs/swipe";

import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";

import Location from "@/assets/images/Location.svg";

import { Container, DistanceText, styles } from "./styles";

type DistanceProps = {
  dog: SwipeDog;
  /** Keeps the slot, so nothing under it moves, but draws no chip. */
  hidden?: boolean;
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

const Distance: React.FC<DistanceProps> = ({ dog, hidden = false }) => {
  const [_t, i18n] = useTranslation();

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
          {formatDistance(dog.distance ?? 0, i18n.language)}
        </DistanceText>
      </View>
    </Container>
  );
};

export default Distance;
