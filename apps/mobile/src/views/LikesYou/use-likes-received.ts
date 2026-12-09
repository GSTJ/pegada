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

const REFRESH_MS = 60_000;

const likesQueryOptions = {
  getNextPageParam: (lastPage: LikesReceived) =>
    lastPage.locked ? undefined : (lastPage.nextCursor ?? undefined),
  staleTime: 15_000,
  // A failure here (no dog profile yet, offline) must not turn into a poll
  // that reports the same error every minute.
  refetchInterval: (query: { state: { status: string } }) =>
    query.state.status === "error" ? (false as const) : REFRESH_MS,
  retry: false,
};

/** For the tab badge: never suspends, so a slow list cannot blank the tab bar. */
export const useLikesReceived = () =>
  api.likes.received.useInfiniteQuery(LIKES_INPUT, likesQueryOptions);

/** For the screen. Same cache entry as the badge, so it is rarely a cold load. */
export const useSuspenseLikesReceived = () =>
  api.likes.received.useSuspenseInfiniteQuery(LIKES_INPUT, likesQueryOptions);

/** What the screen and the tab badge both read: the list's real size. */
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
