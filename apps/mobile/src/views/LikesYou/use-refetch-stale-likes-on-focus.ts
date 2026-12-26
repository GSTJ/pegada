import { useCallback } from "react";

import { useFocusEffect } from "expo-router";

import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";

import { api } from "@/contexts/trpc-provider";
import { setLikesOnScreen } from "@/views/LikesYou/likes-staleness";

/**
 * Refetch the list when the screen comes into focus and it has gone stale.
 *
 * The callback must stay the same across renders: `useFocusEffect` runs it again
 * whenever it changes on a focused screen. A query result is a new object on
 * every render, so depending on one refetched every time the list turned stale,
 * and with no pause at all while the request kept failing. Asking the client
 * reads the current staleness without depending on any of that.
 */
export const useRefetchStaleLikesOnFocus = () => {
  const queryClient = useQueryClient();

  useFocusEffect(
    useCallback(() => {
      setLikesOnScreen(true);
      void queryClient.refetchQueries({
        queryKey: getQueryKey(api.likes.received),
        type: "active",
        stale: true,
      });

      return () => setLikesOnScreen(false);
    }, [queryClient]),
  );
};
