import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";
import { useUnistyles } from "react-native-unistyles";

import { Button } from "@/components/Button";
import { showDogShareOptions } from "@/components/DogShareOptions";
import { Text } from "@/components/text";
import { api } from "@/contexts/trpc-provider";
import { useTabBarInset } from "@/hooks/use-tab-bar-inset";

import { styles } from "../styles";

/**
 * Honest zero: no placeholder faces, no teaser numbers. The one thing to do
 * from here is bring someone, so the action is the same share sheet the empty
 * deck uses.
 */
export const EmptyLikes = ({ name }: { name: string }) => {
  const { t } = useTranslation();
  const { theme } = useUnistyles();
  const tabBarInset = useTabBarInset();

  // Not a suspense query: the empty state is what someone is already looking
  // at, so it must not go blank while the dog loads.
  const { data: dog } = api.myDog.get.useQuery(undefined, {
    refetchOnMount: false,
  });

  return (
    <View
      testID="likes-you-empty"
      style={[
        styles.emptyRoot,
        { paddingBottom: theme.spacing[12] + tabBarInset },
      ]}
    >
      <View style={styles.emptyText}>
        <Text fontWeight="semibold" fontSize="lg" style={styles.emptyTitle}>
          {t("likesYou.empty.title")}
        </Text>
        <Text fontSize="xs" style={styles.emptyDescription}>
          {t("likesYou.empty.description", { name })}
        </Text>
      </View>
      {dog ? (
        <Button
          variant="outline"
          onPress={() => void showDogShareOptions(dog, "likes_you")}
        >
          {t("likesYou.empty.share", { name })}
        </Button>
      ) : null}
    </View>
  );
};
