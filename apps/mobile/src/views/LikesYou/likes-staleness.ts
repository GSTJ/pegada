import type { api } from "@/contexts/trpc-provider";

type LikesList = Pick<
  ReturnType<typeof api.useUtils>["likes"]["received"],
  "invalidate"
>;

/** Whether the Likes screen is the focused one, kept by its focus effect. */
let onScreen = false;

export const setLikesOnScreen = (value: boolean) => {
  onScreen = value;
};

/**
 * A deck swipe may have answered a like, so the list can be a dog behind.
 *
 * The tab is mounted from launch, so a plain invalidate downloads the whole
 * list after every swipe, opened or not. Marking it stale is enough: the screen
 * refetches when it next gets focus.
 *
 * Two cases cannot wait for that. The screen may already be focused, when
 * someone got there before the swipe's answer did. And a request already on the
 * wire may predate the swipe, and would mark its old list fresh on arrival, so
 * it is cancelled and sent again.
 */
export const markLikesStale = (received: LikesList) => {
  void received.invalidate(undefined, { refetchType: "none" });
  void received.invalidate(undefined, {
    predicate: (query) => onScreen || query.state.fetchStatus === "fetching",
  });
};
