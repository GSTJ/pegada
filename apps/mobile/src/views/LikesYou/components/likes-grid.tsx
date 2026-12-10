import type { LikedDog } from "../use-likes-received";

import type { AccessibilityActionEvent } from "react-native";

import * as React from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import { router } from "expo-router";

import { useTranslation } from "react-i18next";
import { useUnistyles } from "react-native-unistyles";

import confusedEmoji from "@/assets/images/ConfusedEmoji.webp";
import heartEyesEmoji from "@/assets/images/HeartEyesEmoji.webp";
import { Image } from "@/components/image";
import { Text } from "@/components/text";
import { getTrcpContext } from "@/contexts/trcp-context";
import { useTabBarInset } from "@/hooks/use-tab-bar-inset";
import { haptics } from "@/services/haptics";
import { useGetFormattedYears } from "@/services/use-get-formatted-years";
import { SceneName } from "@/types/scene-name";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

import { COLUMNS, Picture, Pressable, Scrim, styles } from "../styles";

const LIKE_ACTION = "likeBack";
const PASS_ACTION = "pass";

const keyExtractor = (dog: LikedDog) => dog.id;

const openProfile = (dog: LikedDog) => {
  // The profile reads the dog from the cache, same as it does from Messages.
  getTrcpContext().dog.get.setData({ id: dog.id }, dog);

  router.push({
    pathname: `${SceneName.Profile}/[id]`,
    params: { id: dog.id, source: "likes_you" },
  });
};

const LikeCard = ({
  dog,
  busy,
  onAnswer,
}: {
  dog: LikedDog;
  busy: boolean;
  onAnswer: (dog: LikedDog, swipeType: Swipe) => void;
}) => {
  const { t } = useTranslation();
  const getFormattedYears = useGetFormattedYears();
  const [firstName] = dog.name.split(" ");
  const [photo] = dog.images;

  // On iOS the card is one accessibility element and the two buttons inside it
  // are not reachable on their own, so VoiceOver and TalkBack get the same two
  // answers as actions on the card. The buttons stay for everyone else.
  const accessibilityActions = [
    { name: LIKE_ACTION, label: t("likesYou.likeBack", { name: firstName }) },
    { name: PASS_ACTION, label: t("likesYou.pass", { name: firstName }) },
  ];
  const onAccessibilityAction = ({ nativeEvent }: AccessibilityActionEvent) => {
    if (busy) return;

    if (nativeEvent.actionName === LIKE_ACTION) onAnswer(dog, Swipe.Like);
    if (nativeEvent.actionName === PASS_ACTION) onAnswer(dog, Swipe.Dislike);
  };

  return (
    <View style={styles.slot}>
      <Pressable
        testID={`likes-you-card-${dog.id}`}
        accessibilityRole="button"
        accessibilityLabel={dog.name}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        style={styles.tile}
        onPress={() => openProfile(dog)}
      >
        <Picture
          source={{
            uri: photo?.url,
            blurhash: photo?.blurhash ?? undefined,
          }}
          style={styles.picture}
        />
        <Scrim
          style={styles.scrim}
          colors={["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0.65)"]}
        />
        <View style={styles.cardFooter} pointerEvents="box-none">
          <Text fontWeight="bold" numberOfLines={1} style={styles.cardName}>
            {firstName}
            {dog.birthDate ? `, ${getFormattedYears(dog.birthDate)}` : ""}
          </Text>
          <View style={styles.cardActions} pointerEvents="box-none">
            <Pressable
              testID={`likes-you-pass-${dog.id}`}
              accessibilityRole="button"
              accessibilityLabel={t("likesYou.pass", { name: firstName })}
              disabled={busy}
              hitSlop={6}
              style={styles.action}
              onPress={() => {
                haptics.selection();
                onAnswer(dog, Swipe.Dislike);
              }}
            >
              <Image source={confusedEmoji} style={styles.actionEmoji} />
            </Pressable>
            <Pressable
              testID={`likes-you-like-${dog.id}`}
              accessibilityRole="button"
              accessibilityLabel={t("likesYou.likeBack", { name: firstName })}
              disabled={busy}
              hitSlop={6}
              style={styles.action}
              onPress={() => {
                haptics.selection();
                onAnswer(dog, Swipe.Like);
              }}
            >
              <Image source={heartEyesEmoji} style={styles.actionEmoji} />
            </Pressable>
          </View>
        </View>
      </Pressable>
    </View>
  );
};

/** Premium: every dog that liked us and has not been answered, newest first. */
export const LikesGrid = ({
  dogs,
  header,
  pendingId,
  onAnswer,
  onEndReached,
  loadingMore,
  onRefresh,
  refreshing,
}: {
  dogs: LikedDog[];
  header: React.ReactElement;
  pendingId: string | undefined;
  onAnswer: (dog: LikedDog, swipeType: Swipe) => void;
  onEndReached: () => void;
  loadingMore: boolean;
  onRefresh: () => void;
  refreshing: boolean;
}) => {
  const { theme } = useUnistyles();
  const tabBarInset = useTabBarInset();

  return (
    <FlatList
      testID="likes-you-grid"
      style={styles.container}
      contentContainerStyle={[
        styles.gridContent,
        { paddingBottom: theme.spacing[6] + tabBarInset },
      ]}
      scrollIndicatorInsets={{ bottom: tabBarInset }}
      data={dogs}
      numColumns={COLUMNS}
      keyExtractor={keyExtractor}
      ListHeaderComponent={<View style={styles.gridHeader}>{header}</View>}
      renderItem={({ item }) => (
        <LikeCard dog={item} busy={pendingId === item.id} onAnswer={onAnswer} />
      )}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.6}
      onRefresh={onRefresh}
      refreshing={refreshing}
      ListFooterComponent={
        loadingMore ? (
          <ActivityIndicator style={styles.footerLoader} />
        ) : undefined
      }
    />
  );
};
