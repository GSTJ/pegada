import type { Match } from "../..";

import * as React from "react";
import { View } from "react-native";

import { useRouter } from "expo-router";

import { PostHogMaskView } from "posthog-react-native";
import { useTranslation } from "react-i18next";

import { styles as componentsStyles } from "@/components/layout";
import { ThinkingEmoji } from "@/components/MatchActionBar/styles";
import { Text } from "@/components/text";
import { SceneName } from "@/types/scene-name";
import { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

import { Container, emojiSize, Picture, styles } from "./styles";

const getEmojiBySwipeType = (swipeType?: Swipe) => {
  switch (swipeType) {
    case Swipe.Maybe:
      return ThinkingEmoji;
    default:
      return null;
  }
};

/**
 * The row's spoken label carries the message, and on Android it becomes the
 * row's `contentDescription`, which session replay reads for its own markers:
 * `ph-no-mask` there would switch masking off for everything inside the row.
 */
const toAccessibilityLabel = (name: string, preview: string) =>
  `${name} ${preview}`.replaceAll(/ph-no-/gi, "ph no ");

type MessageProps = {
  item: Match;
};

export const Message: React.FC<MessageProps> = ({ item }) => {
  const router = useRouter();
  const { t } = useTranslation();

  const Emoji = getEmojiBySwipeType(
    // TODO: Return this when we get swipeType back
    undefined, // item.interest?.swipeType
  );

  const preview = item.lastMessage?.content ?? t("matches.sendFirstMessage");

  return (
    <Container
      testID="messages-chat-row"
      onPress={() =>
        router.push({
          pathname: `${SceneName.Chat}/[matchId]`,
          params: { dogId: item.dog.id, matchId: item.id },
        })
      }
      style={styles.container}
      accessible
      // Without its own label the row would be read from its children, which
      // includes the mask's "ph-no-capture" marker instead of the message.
      accessibilityLabel={toAccessibilityLabel(item.dog.name, preview)}
    >
      <View>
        <Picture
          source={{
            uri: item.dog.images[0]?.url,
            blurhash: item.dog.images[0]?.blurhash ?? undefined,
          }}
          style={styles.picture}
        />
        {Emoji ? (
          <View style={styles.emojiContainer}>
            <Emoji style={emojiSize} />
          </View>
        ) : null}
      </View>
      <View style={componentsStyles.fill}>
        <Text fontWeight="semibold" numberOfLines={1}>
          {item.dog.name}
        </Text>
        {/* What people write to each other is masked in session recordings. */}
        <PostHogMaskView>
          <Text fontSize="xs" numberOfLines={2}>
            {preview}
          </Text>
        </PostHogMaskView>
      </View>
    </Container>
  );
};
