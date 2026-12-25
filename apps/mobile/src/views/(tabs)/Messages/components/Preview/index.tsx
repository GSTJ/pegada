import type { SwipeDog } from "@/store/reducers/dogs/swipe";

import * as React from "react";
import { View } from "react-native";

import { useRouter } from "expo-router";

import { Text } from "@/components/text";
import { useAvatarSource } from "@/hooks/use-avatar-source";
import { SceneName } from "@/types/scene-name";

import { Container, Picture, styles } from "./styles";

type PreviewProps = {
  item: {
    id: string;
    dog: SwipeDog;
  };
};

export const Preview: React.FC<PreviewProps> = ({ item }) => {
  const router = useRouter();
  const avatar = useAvatarSource(item.dog.images[0]);

  return (
    <Container
      onPress={() =>
        router.push({
          pathname: `${SceneName.Chat}/[matchId]`,
          params: { dogId: item.dog.id, matchId: item.id },
        })
      }
      style={styles.container}
    >
      <Picture {...avatar} style={styles.picture} />
      <View style={styles.content}>
        <Text fontSize="xs" fontWeight="semibold" numberOfLines={1}>
          {item.dog.name}
        </Text>
      </View>
    </Container>
  );
};
