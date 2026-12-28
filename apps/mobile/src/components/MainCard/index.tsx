import type { SwipeDog } from "@/store/reducers/dogs/swipe";

import { useEffect, useRef, useState } from "react";
import * as React from "react";
import { Platform, Pressable, View } from "react-native";

import { useRouter } from "expo-router";

import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import { useSelector } from "react-redux";

import { PressableArea } from "@/components/pressable-area";
import { getTrcpContext } from "@/contexts/trcp-context";
import { analytics } from "@/services/analytics";
import { haptics } from "@/services/haptics";
import { getNextCardFirstPhotoUrl } from "@/store/selectors";
import { SceneName } from "@/types/scene-name";

import Distance from "./components/Distance";
import Pagination from "./components/Pagination";
import PersonalInfo from "./components/PersonalInfo";
import { createPhotoBrowseTracker } from "./photo-browse-tracker";
import {
  getMountedPhotos,
  getNextPhotoUrl,
  getPrefetchUrls,
  prefetchPhotos,
} from "./prefetch-photos";
import { Container, Picture, Scrim, styles } from "./styles";

const EDGE_TILT = 0.8;
const EDGE_SPRING = { duration: 240, dampingRatio: 0.9 } as const;

const START_IMAGE_INDEX = 0;

// oxlint-disable-next-line typescript/consistent-type-definitions -- `Container` is a reanimated Animated.View, whose props carry a string index signature. `interface … extends` keeps the members below at their declared types; the `{…} & Props` intersection the rule wants intersects each of them with the index signature's `any` and silently widens all three to `any`.
export interface VisitingCardProps extends React.ComponentProps<
  typeof Container
> {
  dog: SwipeDog;
  shouldShowPersonalInfo?: boolean;
  startImageIndex?: number;
  /** Only the top card of the deck warms photos; every other card stays idle. */
  isTopCard?: boolean;
  /** Extra words for the distance chip, e.g. that the dog is past the radius. */
  distanceNote?: string;
}

const VisitingCard: React.FC<VisitingCardProps> = ({
  dog,
  shouldShowPersonalInfo = true,
  startImageIndex = START_IMAGE_INDEX,
  isTopCard = false,
  distanceNote,
  ...props
}) => {
  const { images = [] } = dog;
  const [currentImage, setCurrentImage] = useState(startImageIndex);
  const [failedIds, setFailedIds] = useState<string[]>([]);
  const router = useRouter();
  // One tracker for the life of this card, so each photo index reports once.
  const browseTracker = useRef(
    createPhotoBrowseTracker(startImageIndex, (index) =>
      analytics.track({
        event_type: "Card Photo Browsed",
        event_properties: { index },
      }),
    ),
  );
  const reduceMotion = useReducedMotion();

  const tilt = useSharedValue(0);

  const currentPhoto = images[currentImage];
  const keepNeighbours = isTopCard && Platform.OS === "android";
  const mountedPhotos = getMountedPhotos(images, currentImage, {
    keepNeighbours,
    failedIds,
  });

  const nextCardPhotoUrl = useSelector(getNextCardFirstPhotoUrl);
  const nextPhotoUrl = getNextPhotoUrl(images, currentImage);
  const upcomingCardPhotoUrl = isTopCard ? nextCardPhotoUrl : undefined;

  // Only the top card warms anything: the photo after the one on screen, which
  // re-runs on every tap through the photos, and the first photo of the card
  // underneath. The rest of the deck stays idle so a full-resolution decode
  // never piles up on Android, where the neighbours are mounted instead and the
  // card underneath has already loaded its own first photo.
  useEffect(() => {
    if (!isTopCard || keepNeighbours) return;

    void prefetchPhotos(
      getPrefetchUrls({
        nextPhotoUrl,
        nextCardPhotoUrl: upcomingCardPhotoUrl,
      }),
    );
  }, [isTopCard, keepNeighbours, nextPhotoUrl, upcomingCardPhotoUrl]);

  const openUserProfile = () => {
    // Keep the pushed screen warm so the native transition never lands on a
    // loading fallback between the card and its profile.
    getTrcpContext().dog.get.setData({ id: dog.id }, dog);
    router.push({
      pathname: `${SceneName.Profile}/[id]`,
      params: {
        id: dog.id,
        currentImageIndex: currentImage,
        source: "deck",
      },
    });
  };

  const showPhotoEdge = (degrees: number) => {
    haptics.selection();
    if (reduceMotion) return;
    tilt.value = withSequence(
      withSpring(degrees, EDGE_SPRING),
      withSpring(0, EDGE_SPRING),
    );
  };

  const gotoPreviousImage = () => {
    // If there is only one image, open the user profile for now.
    // Not ideal to be here, but improves UX a little - just a quick fix
    if (images.length <= 1 && shouldShowPersonalInfo) return openUserProfile();

    if (currentImage !== 0) {
      browseTracker.current(currentImage - 1);
      return setCurrentImage((index) => index - 1);
    }

    showPhotoEdge(-EDGE_TILT);
  };

  const gotoNextImage = () => {
    // If there is only one image, open the user profile for now.
    // Not ideal to be here, but improves UX a little - just a quick fix
    if (images.length <= 1 && shouldShowPersonalInfo) return openUserProfile();

    if (currentImage + 1 < images.length) {
      browseTracker.current(currentImage + 1);
      return setCurrentImage((index) => index + 1);
    }
    showPhotoEdge(EDGE_TILT);
  };

  const transform = useAnimatedStyle(() => {
    "worklet";
    return { transform: [{ rotateZ: `${tilt.value}deg` }] };
  });

  return (
    <Container testID="swipe-card" {...props} style={[props.style, transform]}>
      {mountedPhotos.map((photo) => {
        const isCurrent = photo === currentPhoto;

        return (
          <Picture
            key={photo.id}
            source={{
              uri: photo.url,
              blurhash: photo.blurhash ?? undefined,
            }}
            style={isCurrent ? undefined : styles.neighbour}
            importantForAccessibility={
              isCurrent ? undefined : "no-hide-descendants"
            }
            onError={
              keepNeighbours
                ? () => setFailedIds((ids) => [...new Set(ids).add(photo.id)])
                : undefined
            }
          />
        );
      })}
      <Scrim
        style={styles.scrim}
        colors={[
          "rgba(0, 0, 0, .5)",
          "rgba(0, 0, 0, 0)",
          "rgba(0, 0, 0, 0)",
          "rgba(0, 0, 0, 0)",
        ]}
      />
      <View style={styles.upperPart}>
        <Distance dog={dog} note={distanceNote} />
        <Pagination pages={images.length} currentPage={currentImage} />
        <View style={styles.carouselContainer}>
          <Pressable style={styles.previousImage} onPress={gotoPreviousImage} />
          <Pressable style={styles.nextImage} onPress={gotoNextImage} />
        </View>
      </View>
      {Boolean(shouldShowPersonalInfo) && (
        <PressableArea
          testID="swipe-card-open-profile"
          onPress={openUserProfile}
        >
          <PersonalInfo dog={dog} />
        </PressableArea>
      )}
    </Container>
  );
};

export default VisitingCard;
