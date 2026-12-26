import type { MessagePages } from "./message-pages";

import { useEffect } from "react";

import { useLocalSearchParams } from "expo-router";

import { focusManager, onlineManager } from "@tanstack/react-query";

import { getTrcpContext } from "@/contexts/trcp-context";
import { sendError } from "@/services/error-tracking";
import { queryClient } from "@/services/query-client";

import { addMessages, getCursor, getNewestListed } from "./message-pages";

const REFRESH_INTERVAL = 5000;

/** The most the API returns at once. */
const LIMIT = 100;

/** Same grace react-query gives a suspense query before refetching on mount. */
const JUST_LOADED_MS = 1000;

type Message = MessagePages["pages"][number][number];

/** Everything after `gt`. One request, unless more than `LIMIT` arrived. */
const fetchMessagesAfter = async (
  matchId: string,
  gt?: Date,
  lt?: Date,
): Promise<Message[]> => {
  const messages = await getTrcpContext().message.allByMatch.fetch({
    matchId,
    limit: LIMIT,
    gt,
    lt,
  });

  // Without a cursor nothing is loaded yet, and scrolling up gets the rest
  if (!gt || messages.length < LIMIT) return messages;

  const older = await fetchMessagesAfter(
    matchId,
    gt,
    messages.at(-1)?.createdAt,
  );
  return [...messages, ...older];
};

export const useFetchNewMessages = () => {
  const { matchId } = useLocalSearchParams();

  useEffect(() => {
    const queryKey = ["messages", matchId];
    // Read a little of what we have again until a poll brings nothing new
    let overlap = true;

    const fetchNewMessages = async ({ isReturning = false } = {}) => {
      try {
        const loaded = queryClient.getQueryData<MessagePages>(queryKey);
        if (!loaded) return;

        const newest = getNewestListed(loaded);
        const cursor = getCursor(loaded, overlap);
        // If this one hangs, the next poll must not be the same request:
        // react-query would have it wait for this one
        overlap = false;
        const messages = await fetchMessagesAfter(matchId as string, cursor);

        // Deleting an account deletes its conversations. The answer starts
        // before the newest message we have, so without it, start over.
        const isGone =
          newest &&
          cursor &&
          cursor < newest.createdAt &&
          !messages.some(({ id }) => id === newest.id);
        if (isGone) {
          await queryClient.resetQueries({ queryKey });
          return;
        }

        // The cache may have changed while the request was out
        const data = queryClient.getQueryData<MessagePages>(queryKey);
        if (!data) return;

        const updated = addMessages(data, messages, !isReturning);
        overlap = updated !== data;
        if (!overlap) return;

        queryClient.setQueryData(queryKey, updated);

        const lastMessage = updated.pages[0]?.[0];

        // Update last message for this match
        getTrcpContext().match.getAll.setData(undefined, (matches) => {
          if (!matches) return undefined;
          const match = matches.find((match) => match.id === matchId);
          if (!match) return matches;
          return [
            ...matches.filter((match) => match.id !== matchId),
            {
              ...match,
              lastMessage,
            },
          ];
        });
      } catch (error) {
        overlap = true;
        // Deals with pooling errors silently
        sendError(error);
      }
    };

    const onReturn = (isBack: boolean) => {
      if (!isBack) return;
      overlap = true;
      void fetchNewMessages({ isReturning: true });
    };

    const loadedAt = queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
    if (Date.now() - loadedAt > JUST_LOADED_MS) onReturn(true);

    const intervalId = setInterval(fetchNewMessages, REFRESH_INTERVAL);
    const unsubscribeFocus = focusManager.subscribe(onReturn);
    const unsubscribeOnline = onlineManager.subscribe(onReturn);

    // Clean up on unmount
    return () => {
      clearInterval(intervalId);
      unsubscribeFocus();
      unsubscribeOnline();

      // Unmark all messages as new
      queryClient.setQueryData<MessagePages>(queryKey, (oldData) => {
        // Gone after a logout. An empty entry would pass for a loaded chat.
        if (!oldData) return undefined;

        const updatedPages = oldData.pages.map((page) =>
          page.map((message) => ({ ...message, newMessage: false })),
        );

        return { ...oldData, pages: updatedPages };
      });
    };
  }, [matchId]);
};
