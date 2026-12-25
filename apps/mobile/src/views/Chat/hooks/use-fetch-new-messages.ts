import type { MessagePages } from "./message-sync";

import { useEffect } from "react";

import { useLocalSearchParams } from "expo-router";

import { focusManager, onlineManager } from "@tanstack/react-query";

import { getTrcpContext } from "@/contexts/trcp-context";
import { sendError } from "@/services/error-tracking";
import { queryClient } from "@/services/query-client";

import { applySync, planSync, SYNC_LIMIT } from "./message-sync";

const REFRESH_INTERVAL = 5000;

/** Two polls, 10s, is longer than a message can take to become visible. */
const QUIET_POLLS = 2;

/** Same grace react-query gives a suspense query before refetching on mount. */
const JUST_LOADED_MS = 1000;

/**
 * Keeps a loaded conversation up to date until the returned function is
 * called: a poll every five seconds, and one catch-up request whenever we may
 * have been away (chat reopened, app back in the foreground, back online).
 */
export const startMessageSync = (matchId: string) => {
  const queryKey = ["messages", matchId];

  const loadedAt = queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0;
  let catchUp: "due" | "running" | "done" =
    Date.now() - loadedAt > JUST_LOADED_MS ? "due" : "done";
  let quietPolls = 0;

  const sync = async () => {
    const loaded = queryClient.getQueryData<MessagePages>(queryKey);
    if (!loaded) return;

    // While a catch-up is still out this is a plain poll, so a connection that
    // hangs until the timeout does not hold back new messages.
    const request = planSync(loaded, {
      catchUp: catchUp === "due",
      isQuiet: quietPolls >= QUIET_POLLS,
    });

    if (request.catchUp) catchUp = "running";

    try {
      const answer = await getTrcpContext().message.allByMatch.fetch({
        matchId,
        limit: SYNC_LIMIT,
        gt: request.gt,
      });

      if (request.catchUp) catchUp = "done";

      // Read again, the cache may have changed while the request was out
      const data = queryClient.getQueryData<MessagePages>(queryKey);
      if (!data) return;

      const updated = applySync(data, answer, request);

      quietPolls = updated === data ? quietPolls + 1 : 0;
      if (updated === data) return;

      queryClient.setQueryData<MessagePages>(queryKey, updated);

      const lastMessage = updated.pages[0]?.find(
        (message) => !message.deletedAt,
      );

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
      // The next poll tries it again
      if (request.catchUp) catchUp = "due";

      // Deals with pooling errors silently
      sendError(error);
    }
  };

  const onReturn = (isBack: boolean) => {
    if (!isBack) return;
    if (catchUp === "done") catchUp = "due";
    void sync();
  };

  if (catchUp === "due") void sync();

  const intervalId = setInterval(sync, REFRESH_INTERVAL);
  const unsubscribeFocus = focusManager.subscribe(onReturn);
  const unsubscribeOnline = onlineManager.subscribe(onReturn);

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
};

export const useFetchNewMessages = () => {
  const { matchId } = useLocalSearchParams();

  useEffect(() => startMessageSync(matchId as string), [matchId]);
};
