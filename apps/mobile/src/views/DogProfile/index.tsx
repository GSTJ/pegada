import type { SwipeDog } from "@/store/reducers/dogs/swipe";
import type { DogProfileSource } from "@pegada/shared/analytics/events";

import { useEffect, useState } from "react";
import * as React from "react";
import { ActivityIndicator, Alert, View, ScrollView } from "react-native";

import { router, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { Header, HeaderBackButton } from "@react-navigation/elements";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUnistyles } from "react-native-unistyles";
import { useDispatch, useSelector } from "react-redux";

import { showDogShareOptions } from "@/components/DogShareOptions";
import MainCard from "@/components/MainCard";
import { MatchActionBar } from "@/components/MatchActionBar";
import {
  NetworkBoundary,
  UnknownErrorComponent,
} from "@/components/NetworkBoundary";
import { showReportSheet } from "@/components/ReportSheet";
import { getTrcpContext } from "@/contexts/trcp-context";
import { api } from "@/contexts/trpc-provider";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";
import { useGetFormattedYears } from "@/services/use-get-formatted-years";
import { Actions } from "@/store/reducers";
import { getCurrentCardId } from "@/store/selectors";
import { SceneName } from "@/types/scene-name";
import { useCustomTopInset } from "@/views/(tabs)/Swipe";
import { swipeHandlerRef } from "@/views/(tabs)/Swipe/components/SwipeHandler";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";
import { BreedTag } from "@/views/DogProfile/components/breed-tag";
import GoBack from "@/views/DogProfile/components/GoBack";
import { leaveProfile, useAnswerLike } from "@/views/LikesYou/answer-like";

import * as S from "./styles";
import { styles } from "./styles";

/** `source` param: the profile was opened from the Likes tab, not the deck. */
const LIKES_YOU_SOURCE: DogProfileSource = "likes_you";

export const ShareButton: React.FC<{ dog: SwipeDog }> = ({ dog }) => {
  const { t } = useTranslation();

  const [firstName] = dog.name.split(" ");

  return (
    <S.ShareButton
      style={styles.shareButton}
      hitSlop={{ top: 10, bottom: 10, right: 20, left: 20 }}
    >
      <S.ActionLabel
        testID="dog-profile-share"
        onPress={() => showDogShareOptions(dog, "dog_profile")}
        fontWeight="bold"
        color="primary"
        style={styles.actionLabel}
      >
        {t("dogProfile.shareProfile", { name: firstName })}
      </S.ActionLabel>
    </S.ShareButton>
  );
};

/**
 * What happens to the reported dog once the complaint is filed: it leaves the
 * deck as a dislike and the profile closes. Unchanged from when reporting was
 * a mailto, and it runs after the fallback too.
 */
const dismissReportedDog = async (dog: SwipeDog) => {
  try {
    await getTrcpContext().client.swipe.swipe.mutate({
      id: dog.id,
      swipeType: Swipe.Dislike,
    });

    getTrcpContext().match.getAll.setData(undefined, (request) => {
      if (!request) return [];
      return request.filter((match) => match.dog.id !== dog.id);
    });
    // A dog opened from the Likes tab leaves that list too.
    void getTrcpContext().likes.received.invalidate();

    router.back();
  } catch (error) {
    // Silently fail: the report is already recorded, and leaving the profile
    // open is a smaller failure than an error dialog on top of the toast.
    sendError(error);
  }
};

export const reportUser = (dog: SwipeDog) => {
  showReportSheet({ id: dog.id, name: dog.name }, () => {
    void dismissReportedDog(dog);
  });
};

const useSwipeHandler = (id: string, source?: string) => {
  const currentCardId = useSelector(getCurrentCardId);
  const dispatch = useDispatch();
  const { answer } = useAnswerLike();

  return (swipeType: Swipe) => {
    // Opened from the Likes tab, the dog is not in the deck. Answer it there
    // instead, so the deck's own card bookkeeping is left alone, and stay on
    // the profile if it fails. The profile closes from inside the answer, ahead
    // of the new-match screen, so a match is not popped by our own back.
    if (source === LIKES_YOU_SOURCE) {
      void answer({ id }, swipeType, { onAnswered: leaveProfile });
      return;
    }

    router.back();

    if (id === currentCardId && swipeHandlerRef.current) {
      return swipeHandlerRef.current.gotoDirection(swipeType);
    }

    dispatch(Actions.dogs.swipe.request({ id, swipeType }));
  };
};

const DogProfile = () => {
  const {
    id,
    currentImageIndex = 0,
    matchId,
    source = "deck",
  } = useLocalSearchParams<{
    id: string;
    currentImageIndex?: string;
    matchId?: string;
    source?: DogProfileSource;
  }>();

  const swipeHandler = useSwipeHandler(id as string, source);
  const { t } = useTranslation();

  const insets = useSafeAreaInsets();
  const topInset = useCustomTopInset();
  const router = useRouter();

  const { theme } = useUnistyles();

  const matchActionBarHeight = topInset + 100;

  const [unmatchLoading, setUnmatchLoading] = useState(false);
  const handleUnmatch = async () => {
    try {
      setUnmatchLoading(true);
      await getTrcpContext().client.swipe.swipe.mutate({
        id: id as string,
        swipeType: Swipe.Dislike,
      });

      getTrcpContext().match.getAll.setData(undefined, (request) => {
        if (!request) return [];
        return request.filter((match) => match.dog.id !== id);
      });

      router.push(SceneName.Messages);
    } catch (error) {
      sendError(error);

      Alert.alert(
        t("dogProfile.somethingWrong"),
        t("dogProfile.tryAgainLater"),
      );
    } finally {
      setUnmatchLoading(false);
    }
  };

  const [dog] = api.dog.get.useSuspenseQuery(
    { id: id as string },
    { refetchOnMount: false },
  );

  const [firstName] = dog.name.split(" ");

  // Once per opened profile, after the dog has loaded so a profile that never
  // rendered does not count as viewed.
  useEffect(() => {
    analytics.track({
      event_type: "Dog Profile Viewed",
      event_properties: { dog_id: dog.id, source },
    });
  }, [dog.id, source]);

  const mainCardStyle = {
    paddingTop: Math.max(insets.top, theme.spacing[6]),
    borderRadius: 0,
    height: S.CARD_HEIGHT,
  };

  const getFormattedYears = useGetFormattedYears();

  return (
    <>
      <ScrollView style={styles.container} bounces={false}>
        <StatusBar style="light" />

        <View style={{ backgroundColor: theme.colors.black }}>
          <MainCard
            startImageIndex={Number(currentImageIndex)}
            shouldShowPersonalInfo={false}
            style={mainCardStyle}
            dog={dog}
          />
        </View>

        <GoBack testID="dog-profile-close" onPress={() => router.back()} />

        <View
          style={[
            styles.bottomColumn,
            {
              paddingBottom: matchId ? theme.spacing[8] : matchActionBarHeight,
            },
          ]}
        >
          <View style={styles.content}>
            <BreedTag breed={dog.breed} />
            <S.Name
              testID="dog-profile-name"
              numberOfLines={1}
              style={styles.name}
              fontWeight="black"
              fontSize="xl"
            >
              {dog.name}
              {dog.birthDate ? (
                <S.Age style={styles.age} fontWeight="medium" fontSize="xl">
                  , {getFormattedYears(dog.birthDate)}
                </S.Age>
              ) : undefined}
            </S.Name>
            <View style={{ gap: theme.spacing[7] }}>
              <S.Description style={styles.description}>
                {dog.bio}
              </S.Description>
              {Boolean(matchId) && (
                <S.UnmatchButton
                  disabled={unmatchLoading}
                  onPress={() => {
                    void handleUnmatch();
                  }}
                  style={styles.unmatchButton}
                  hitSlop={{ top: 10, bottom: 10, right: 20, left: 20 }}
                >
                  {unmatchLoading ? (
                    <ActivityIndicator color={theme.colors.primary} />
                  ) : (
                    <S.ActionLabel
                      fontWeight="bold"
                      color="primary"
                      style={styles.actionLabel}
                    >
                      {t("dogProfile.unmatch")}
                    </S.ActionLabel>
                  )}
                </S.UnmatchButton>
              )}
              <ShareButton dog={dog} />
              <S.ReportButton
                testID="dog-profile-report"
                style={styles.reportButton}
                hitSlop={{ top: 10, bottom: 10, right: 20, left: 20 }}
              >
                <S.ActionLabel
                  onPress={() => reportUser(dog)}
                  fontWeight="bold"
                  style={styles.actionLabel}
                >
                  {t("dogProfile.reportName", { name: firstName })}
                </S.ActionLabel>
              </S.ReportButton>
              {__DEV__ && matchId ? (
                <S.ReportButton
                  style={styles.reportButton}
                  hitSlop={{ top: 10, bottom: 10, right: 20, left: 20 }}
                >
                  <S.ActionLabel
                    onPress={() => {
                      router.push({
                        pathname: SceneName.NewMatch,
                        params: { matchDogId: dog.id, matchId },
                      });
                    }}
                    fontWeight="bold"
                    style={styles.actionLabel}
                  >
                    Fake Match Screen
                  </S.ActionLabel>
                </S.ReportButton>
              ) : null}
            </View>
          </View>
        </View>
      </ScrollView>

      {!matchId && (
        <>
          <S.MatchActionBarGradient
            style={[
              styles.matchActionBarGradient,
              { height: matchActionBarHeight + theme.spacing[8] },
            ]}
          />
          <MatchActionBar
            style={{ bottom: topInset }}
            onNope={() => swipeHandler(Swipe.Dislike)}
            onYep={() => swipeHandler(Swipe.Like)}
            onMaybe={() => swipeHandler(Swipe.Maybe)}
          />
        </>
      )}
    </>
  );
};

const ErrorHeaderBackButton = () => {
  const { theme } = useUnistyles();

  return (
    <HeaderBackButton
      displayMode="minimal"
      tintColor={theme.colors.primary}
      onPress={() => router.back()}
    />
  );
};

const DogProfileErrorState = () => {
  const { t } = useTranslation();
  const { theme } = useUnistyles();

  return (
    <View style={styles.errorScreen}>
      <Header
        title={t("dogProfile.dogProfile")}
        headerLeft={ErrorHeaderBackButton}
        headerRightContainerStyle={S.headerRight}
        headerLeftContainerStyle={S.headerLeft}
        headerTintColor={theme.colors.text}
        headerTitleStyle={[
          S.headerTitle,
          {
            fontFamily: theme.typography.fontFamily.bold,
            fontSize: theme.typography.sizes.lg.size,
          },
        ]}
        headerStyle={{
          backgroundColor: theme.colors.background,
        }}
      />

      <UnknownErrorComponent />
    </View>
  );
};

const DogProfileScreen = () => (
  <NetworkBoundary errorFallback={DogProfileErrorState}>
    <DogProfile />
  </NetworkBoundary>
);

export default DogProfileScreen;
