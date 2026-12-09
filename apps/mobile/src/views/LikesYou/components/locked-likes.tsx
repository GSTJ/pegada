import type { LikesReceived } from "../use-likes-received";

import * as React from "react";
import { ScrollView, View } from "react-native";

import { router } from "expo-router";

import { useTranslation } from "react-i18next";

import Premium from "@/assets/images/Premium.svg";
import { Button } from "@/components/Button";
import { Text } from "@/components/text";
import { SceneName } from "@/types/scene-name";

import { Picture, styles } from "../styles";

type Locked = Extract<LikesReceived, { locked: true }>;

const openPaywall = () =>
  router.push({
    pathname: SceneName.UpgradeWall,
    params: { trigger: "likes_you" },
  });

/**
 * What a free account sees: the real count over blurred tiles. The server
 * sends no photo and no id, only a colour per tile, so there is nothing here
 * to unblur. One tile per dog we have a colour for, up to six, so the grid is
 * never fuller than the truth.
 */
export const LockedLikes = ({
  count,
  previews,
  name,
}: Pick<Locked, "count" | "previews"> & { name: string }) => {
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
        {previews.map((preview, index) => (
          // The tiles carry nothing but a colour, so the index is the only
          // identity they have, and the list never reorders.
          // oxlint-disable-next-line react/no-array-index-key
          <View key={index} style={styles.slot}>
            <View
              style={styles.tile}
              accessible
              accessibilityLabel={t("likesYou.lockedTile")}
            >
              {preview.blurhash ? (
                <Picture
                  source={null}
                  placeholder={{ blurhash: preview.blurhash }}
                  placeholderContentFit="cover"
                  style={styles.picture}
                />
              ) : null}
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
