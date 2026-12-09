import type { LikedDog } from "./use-likes-received";

import * as React from "react";
import { useCallback } from "react";
import { View } from "react-native";

import { useFocusEffect } from "expo-router";

import { useTranslation } from "react-i18next";

import { NetworkBoundary } from "@/components/NetworkBoundary";
import { Text } from "@/components/text";
import { api } from "@/contexts/trpc-provider";

import { useAnswerLike } from "./answer-like";
import { EmptyLikes } from "./components/empty-likes";
import { LikesGrid } from "./components/likes-grid";
import { LockedLikes } from "./components/locked-likes";
import { Screen, styles } from "./styles";
import { getLikesCount, useSuspenseLikesReceived } from "./use-likes-received";
import { useRefetchUntilUnlocked } from "./use-refetch-until-unlocked";

const LikesYou = () => {
  const { t } = useTranslation();

  const [dog] = api.myDog.get.useSuspenseQuery(undefined, {
    refetchOnMount: false,
  });
  const [firstName = ""] = (dog?.name ?? "").split(" ");

  const [data, query] = useSuspenseLikesReceived();
  const { answer, pendingId } = useAnswerLike();

  // The tab stays mounted while someone is on the deck or in a profile, so the
  // list can be a swipe behind by the time they come back to it.
  useFocusEffect(
    useCallback(() => {
      if (query.isStale) void query.refetch();
    }, [query]),
  );

  const count = getLikesCount(data);
  const [firstPage] = data.pages;

  // Just bought Premium and the server has not heard yet: keep asking.
  useRefetchUntilUnlocked({
    locked: firstPage?.locked ?? false,
    refetch: query.refetch,
  });

  if (!firstPage || count === 0) return <EmptyLikes name={firstName} />;

  if (firstPage.locked) {
    return (
      <LockedLikes
        count={firstPage.count}
        previewCount={firstPage.previewCount}
        name={firstName}
      />
    );
  }

  const dogs = data.pages.flatMap((page) => (page.locked ? [] : page.items));

  return (
    <LikesGrid
      dogs={dogs}
      pendingId={pendingId}
      onAnswer={(liked: LikedDog, swipeType) => {
        void answer(liked, swipeType);
      }}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) {
          void query.fetchNextPage();
        }
      }}
      loadingMore={query.isFetchingNextPage}
      onRefresh={() => void query.refetch()}
      refreshing={query.isRefetching && !query.isFetchingNextPage}
      header={
        <View style={styles.header}>
          <Text
            testID="likes-you-headline"
            fontWeight="black"
            fontSize="xl"
            style={styles.headline}
          >
            {t("likesYou.headline", { count, name: firstName })}
          </Text>
          <Text color="subtitle" style={styles.description}>
            {t("likesYou.premiumDescription")}
          </Text>
        </View>
      }
    />
  );
};

const LikesYouScreen = () => (
  <Screen style={styles.container} edges={["top"]}>
    <NetworkBoundary>
      <LikesYou />
    </NetworkBoundary>
  </Screen>
);

export default LikesYouScreen;
