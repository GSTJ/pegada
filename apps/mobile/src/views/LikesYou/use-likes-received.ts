import type { RouterOutputs } from "@/contexts/trpc-provider";
import type { InfiniteData } from "@tanstack/react-query";

import { api } from "@/contexts/trpc-provider";

export type LikesReceived = RouterOutputs["likes"]["received"];
export type LikedDog = Extract<
  LikesReceived,
  { locked: false }
>["items"][number];

/** Every page of the list shares one cache entry, keyed by this empty input. */
export const LIKES_INPUT = {} as const;

const COUNT_REFRESH_MS = 60_000;

const likesQueryOptions = {
  getNextPageParam: (lastPage: LikesReceived) =>
    lastPage.locked ? undefined : (lastPage.nextCursor ?? undefined),
  staleTime: 15_000,
  retry: false,
};

/**
 * The list, for the Likes screen only. It is the heavy query (a page of full
 * dogs for Premium), so nothing outside the screen mounts it; it refetches when
 * the screen is focused and stale, and on pull to refresh.
 */
export const useSuspenseLikesReceived = () =>
  api.likes.received.useSuspenseInfiniteQuery(LIKES_INPUT, likesQueryOptions);

/**
 * The number on the tab badge: a count and nothing else, polled once a minute
 * and refetched whenever the app comes back to the foreground. Never suspends,
 * so a slow count cannot blank the tab bar.
 */
export const useLikesCount = () =>
  api.likes.count.useQuery(undefined, {
    staleTime: COUNT_REFRESH_MS / 4,
    refetchInterval: (query) =>
      // A failure here (no dog profile yet, offline) must not turn into a poll
      // that reports the same error every minute.
      query.state.status === "error" ? false : COUNT_REFRESH_MS,
    refetchOnWindowFocus: true,
    retry: false,
  });

/** The list's real size, off its first page. */
export const getLikesCount = (
  data: InfiniteData<LikesReceived> | undefined,
): number => data?.pages[0]?.count ?? 0;

/**
 * Drop one dog from every cached page, and take one off each page's count, so
 * the headline and the tab badge agree with the grid before the refetch lands.
 */
export const removeDogFromLikes = <PageParam>(
  data: InfiniteData<LikesReceived, PageParam> | undefined,
  dogId: string,
): InfiniteData<LikesReceived, PageParam> | undefined => {
  if (!data) return data;

  const wasListed = data.pages.some(
    (page) => !page.locked && page.items.some((dog) => dog.id === dogId),
  );
  if (!wasListed) return data;

  return {
    ...data,
    pages: data.pages.map((page) =>
      page.locked
        ? page
        : {
            ...page,
            count: Math.max(0, page.count - 1),
            items: page.items.filter((dog) => dog.id !== dogId),
          },
    ),
  };
};

/** The badge count with one dog answered, until the refetch confirms it. */
export const removeDogFromCount = <Count extends { count: number }>(
  data: Count | undefined,
): Count | undefined =>
  data ? { ...data, count: Math.max(0, data.count - 1) } : data;
