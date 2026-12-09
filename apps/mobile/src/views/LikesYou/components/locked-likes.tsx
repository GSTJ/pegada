import type { LikesReceived } from "../use-likes-received";

import * as React from "react";
import { ScrollView, View } from "react-native";

import { router } from "expo-router";

import { useTranslation } from "react-i18next";

import Premium from "@/assets/images/Premium.svg";
import { Button } from "@/components/Button";
import { Text } from "@/components/text";
import { SceneName } from "@/types/scene-name";

import { styles } from "../styles";

type Locked = Extract<LikesReceived, { locked: true }>;

/**
 * Stock tile colours, the same in every build for every user. Nothing here
 * comes from a dog: the server sends how many tiles to draw and no more, so
 * there is no photo, colour or hash on the wire to match against the deck.
 */
export const LOCKED_TILE_COLORS = [
  "#C9A7B4",
  "#A9B8CF",
  "#CDBE9E",
  "#A8C7B5",
  "#C4A9CF",
  "#CFAE9D",
] as const;

const openPaywall = () =>
  router.push({
    pathname: SceneName.UpgradeWall,
    params: { trigger: "likes_you" },
  });

/**
 * What a free account sees: the real count over stock tiles. The server sends
 * no photo, id or colour, only how many tiles to draw (the count, capped at
 * six), so there is nothing here to unblur and nothing to match against the
 * deck. The grid is never fuller than the truth.
 */
export const LockedLikes = ({
  count,
  previewCount,
  name,
}: Pick<Locked, "count" | "previewCount"> & { name: string }) => {
  const { t } = useTranslation();

  return (
    <ScrollView
      testID="likes-you-locked"
      style={styles.container}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text
          testID="likes-you-headline"
          fontWeight="black"
          fontSize="xl"
          style={styles.headline}
        >
          {t("likesYou.headline", { count, name })}
        </Text>
        <Text color="subtitle" style={styles.description}>
          {t("likesYou.lockedDescription")}
        </Text>
      </View>
      <View style={styles.grid}>
        {Array.from({ length: previewCount }, (_, index) => (
          // Stock tiles with no identity of their own: the index is all they
          // have, and the list never reorders.
          // oxlint-disable-next-line react/no-array-index-key
          <View key={index} style={styles.slot}>
            <View
              style={[
                styles.tile,
                {
                  backgroundColor:
                    LOCKED_TILE_COLORS[index % LOCKED_TILE_COLORS.length],
                },
              ]}
              accessible
              accessibilityLabel={t("likesYou.lockedTile")}
            >
              <View style={styles.lockedOverlay}>
                <Premium width={28} height={28} fill="white" />
              </View>
            </View>
          </View>
        ))}
      </View>
      <Button
        testID="likes-you-unlock"
        style={styles.cta}
        onPress={openPaywall}
      >
        {t("likesYou.unlock", { name })}
      </Button>
    </ScrollView>
  );
};
