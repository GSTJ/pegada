import type { FeedbackStatus } from "../components/feedback";
import type { MessagePages } from "./message-pages";
import type { RouterOutputs } from "@/contexts/trpc-provider";

import { useLocalSearchParams } from "expo-router";

import { useSuspenseInfiniteQuery } from "@tanstack/react-query";

import { getTrcpContext } from "@/contexts/trcp-context";

import {
  getNextMessagesParam,
  landOlderPage,
  PAGE_SIZE,
} from "./message-pages";
import { useFetchNewMessages } from "./use-fetch-new-messages";

type Message = RouterOutputs["message"]["allByMatch"][number];

export type MessageProps = {
  status?: FeedbackStatus;
  newMessage?: boolean;
  /** Sent from this screen and not in a list from the server yet. */
  unsynced?: boolean;
} & Message;

export const useChatPagination = () => {
  const { matchId } = useLocalSearchParams();

  const fetchMessages = async ({ pageParam }: { pageParam?: Date }) => {
    const response = await getTrcpContext().message.allByMatch.fetch({
      matchId: matchId as string,
      limit: PAGE_SIZE,
      lt: pageParam,
    });

    return response;
  };

  const { data, fetchNextPage, isFetchingNextPage, hasNextPage } =
    useSuspenseInfiniteQuery({
      queryKey: ["messages", matchId],
      queryFn: fetchMessages,
      initialPageParam: undefined,
      getNextPageParam: getNextMessagesParam,
      // A refetch asks for every loaded page again, one after the other.
      // `useFetchNewMessages` catches up in one request instead.
      staleTime: Infinity,
      structuralSharing: (current, landed) =>
        landOlderPage(
          current as MessagePages | undefined,
          landed as MessagePages,
        ),
    });

  const loadMore = () => {
    if (!hasNextPage || isFetchingNextPage) return;

    void fetchNextPage();
  };

  useFetchNewMessages();

  // API returns messages newest-first (createdAt DESC) for cursor pagination.
  // FlashList v2 dropped the `inverted` prop, so the list renders top-down.
  // Reverse so the oldest message renders at the top and the newest renders
  // at the bottom — adjacent to the Send composer, matching chat UX.
  const messages = data ? data.pages.flat().reverse() : [];

  return {
    messages,
    loadMore,
    hasNextPage,
  };
};
