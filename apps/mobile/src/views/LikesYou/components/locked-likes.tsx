import type { LikesReceived } from "../use-likes-received";

import * as React from "react";
import { ScrollView, View } from "react-native";

import { router } from "expo-router";

import { useTranslation } from "react-i18next";
import { useUnistyles } from "react-native-unistyles";

import Logo from "@/assets/images/logo";
import { Button } from "@/components/Button";
import { Text } from "@/components/text";
import { useTabBarInset } from "@/hooks/use-tab-bar-inset";
import { SceneName } from "@/types/scene-name";

import { LockedCardGradient, styles } from "../styles";

type Locked = Extract<LikesReceived, { locked: true }>;

/** The stack never draws more cards than this, however many likes there are. */
export const MAX_LOCKED_CARDS = 3;

/**
 * Where each card in the stack sits, back to front, by how many cards there
 * are. The fan is the same tilted pair the match screen uses, so the stack
 * reads as dogs waiting to be seen rather than as broken images.
 */
const FAN: Record<number, readonly { rotate: number; x: number }[]> = {
  1: [{ rotate: 0, x: 0 }],
  2: [
    { rotate: 8, x: 28 },
    { rotate: -4, x: -16 },
  ],
  3: [
    { rotate: -10, x: -44 },
    { rotate: 10, x: 44 },
    { rotate: 0, x: 0 },
  ],
};

const formatCount = (count: number) => (count > 99 ? "99+" : String(count));

const openPaywall = () =>
  router.push({
    pathname: SceneName.UpgradeWall,
    params: { trigger: "likes_you" },
  });

/**
 * What a free account sees: the real count and a stack of plain cards drawn
 * from the app's own colours and paw mark. Nothing here comes from a dog: the
 * server sends no photo, id, colour or hash, only how many cards to draw (the
 * count, capped), so there is nothing to unblur and nothing to match against
 * the deck. The stack is never fuller than the truth.
 */
export const LockedLikes = ({
  count,
  previewCount,
  name,
}: Pick<Locked, "count" | "previewCount"> & { name: string }) => {
  const { t } = useTranslation();
  const cards = Math.min(previewCount, MAX_LOCKED_CARDS);
  const fan = FAN[cards] ?? [];
  const { theme } = useUnistyles();
  const tabBarInset = useTabBarInset();

  return (
    <ScrollView
      testID="likes-you-locked"
      style={styles.container}
      contentContainerStyle={[
        styles.lockedContent,
        { paddingBottom: theme.spacing[10] + tabBarInset },
      ]}
      scrollIndicatorInsets={{ bottom: tabBarInset }}
    >
      {cards > 0 ? (
        <View style={styles.stack}>
          {fan.map(({ rotate, x }, index) => {
            const isFront = index === fan.length - 1;

            return (
              <View
                // Stock cards with no identity of their own: the index is all
                // they have, and the stack never reorders.
                // oxlint-disable-next-line react/no-array-index-key
                key={index}
                accessible
                accessibilityLabel={t("likesYou.lockedTile")}
                style={[
                  styles.stackCard,
                  isFront ? styles.stackCardFront : styles.stackCardBack,
                  {
                    transform: [{ translateX: x }, { rotate: `${rotate}deg` }],
                  },
                ]}
              >
                {isFront ? (
                  <LockedCardGradient style={styles.stackGradient}>
                    <Logo width={44} height={52} fill="white" />
                    <View style={styles.stackBadge}>
                      <Text fontSize="xs" fontWeight="bold" color="primary">
                        {formatCount(count)}
                      </Text>
                    </View>
                  </LockedCardGradient>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
      <View style={styles.lockedText}>
        <Text
          testID="likes-you-headline"
          fontWeight="black"
          fontSize="xl"
          style={styles.lockedHeadline}
        >
          {t("likesYou.headline", { count, name })}
        </Text>
        <Text color="subtitle" style={styles.lockedDescription}>
          {t("likesYou.lockedDescription")}
        </Text>
      </View>
      <Button
        testID="likes-you-unlock"
        style={styles.lockedCta}
        onPress={openPaywall}
      >
        {t("likesYou.unlock", { name })}
      </Button>
    </ScrollView>
  );
};
