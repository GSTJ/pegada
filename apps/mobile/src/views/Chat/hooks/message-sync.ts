import type { MessageProps } from "./use-chat-pagination";
import type { InfiniteData } from "@tanstack/react-query";

/**
 * How a conversation that is already loaded catches up with the server in one
 * request, however many pages of history are in the cache.
 *
 * Separated from the hook for the same reason `keyboard-anchor.ts` is: which
 * messages to ask for, and what an answer says about the ones already on
 * screen, needs no renderer, no timer and no network to get right.
 *
 * Three rules:
 *
 * **The cursor is a server timestamp.** It comes from the newest message the
 * server has listed, never from the phone's clock, which can be minutes off.
 * Our own messages do not move it until a list includes them (`unsynced`): the
 * reply to `send` says nothing about what the other person wrote just before.
 *
 * **Only page 0 changes.** Every request starts at or after its oldest
 * message, so an answer never overlaps the older pages.
 *
 * **Never leave a hole.** An answer that is full and still does not reach a
 * message we already have means more arrived than fits. The history then
 * starts over from that answer, and older pages load on scroll as usual.
 */

export const PAGE_SIZE = 20;

/** The most `message.allByMatch` accepts. */
export const SYNC_LIMIT = 100;

/**
 * `createdAt` is set just before the row is written, so of two messages sent
 * together the older one can become visible last. Reading this far behind the
 * cursor picks it up.
 */
const OVERLAP_MS = 10_000;

export type MessagePages = InfiniteData<MessageProps[], Date | undefined>;

export type SyncRequest = {
  catchUp: boolean;
  /** Undefined when the server has not listed a single message yet. */
  gt: Date | undefined;
  /** Messages the answer must include, unless they were deleted. */
  expectedIds: Set<string>;
};

/** Still sending, or failed to: dated by the phone, unknown to the server. */
const isPending = (message: MessageProps) => message.status !== undefined;

/**
 * Page 0 outgrows `PAGE_SIZE` as messages arrive and are sent, so any page at
 * least that long may have older messages behind it.
 */
export const getNextMessagesParam = (lastPage: MessageProps[]) =>
  lastPage.length >= PAGE_SIZE ? lastPage.at(-1)?.createdAt : undefined;

/**
 * What to ask the server for.
 *
 * A poll wants what is newer than the cursor. A catch-up also asks again for
 * the newest page we hold, which is how it notices a deleted message.
 *
 * @param isQuiet no new message for longer than one can be late, so a poll
 *                can skip the overlap and get an empty answer.
 */
export const planSync = (
  { pages: [page = []] }: MessagePages,
  { catchUp, isQuiet }: { catchUp: boolean; isQuiet: boolean },
): SyncRequest => {
  const listed = page.filter((message) => !message.unsynced);
  const recent = listed.slice(0, PAGE_SIZE);
  const newest = listed[0]?.createdAt.getTime();
  const oldest = (catchUp ? recent : listed).at(-1)?.createdAt.getTime();

  if (newest === undefined || oldest === undefined) {
    return { catchUp, gt: undefined, expectedIds: new Set() };
  }

  // `gt` is exclusive: one millisecond earlier includes `oldest` itself.
  const start = oldest - 1;
  const cursor = isQuiet ? newest : Math.max(start, newest - OVERLAP_MS);

  return {
    catchUp,
    gt: new Date(catchUp ? start : cursor),
    expectedIds: new Set(catchUp ? recent.map((message) => message.id) : []),
  };
};

/** The cache after an answer. The same object when nothing changed. */
export const applySync = (
  data: MessagePages,
  answer: MessageProps[],
  { catchUp, expectedIds }: SyncRequest,
): MessagePages => {
  const [page = [], ...olderPages] = data.pages;

  // Only a full answer can have left messages out, all of them this old or
  // older.
  const cutoff =
    answer.length >= SYNC_LIMIT ? answer.at(-1)?.createdAt : undefined;
  const newest = page.find((message) => !message.unsynced)?.createdAt;
  const hasHole = Boolean(cutoff && !(newest && cutoff < newest));

  const answerById = new Map(answer.map((message) => [message.id, message]));

  const settle = (message: MessageProps): MessageProps => {
    const listed = answerById.get(message.id);
    const newMessage = catchUp ? false : message.newMessage;

    if (listed && (message.unsynced || message.deletedAt)) {
      return { ...listed, newMessage };
    }

    const isDeleted =
      !listed &&
      !message.deletedAt &&
      expectedIds.has(message.id) &&
      !(cutoff && message.createdAt <= cutoff);

    // Kept and hidden rather than removed: a page that got shorter would read
    // as the end of the history.
    if (isDeleted) return { ...message, deletedAt: new Date() };

    return message.newMessage && catchUp ? { ...message, newMessage } : message;
  };

  const seenIds = new Set<string>();
  const kept = page
    .filter((message) => {
      const isBehindHole = hasHole && cutoff && message.createdAt < cutoff;
      if (isBehindHole && !isPending(message)) return false;
      // A poll can list our message before `send` returns, which leaves two.
      if (seenIds.has(message.id)) return false;
      seenIds.add(message.id);
      return true;
    })
    .map(settle);

  const added = answer
    .filter((message) => !seenIds.has(message.id))
    .map((message) => ({ ...message, newMessage: !catchUp }));

  const isUnchanged =
    !hasHole &&
    added.length === 0 &&
    kept.length === page.length &&
    kept.every((message, index) => message === page[index]);

  if (isUnchanged) return data;

  const firstPage = [
    // Pending messages stay last on screen. Sorting them by the phone's clock
    // would drop them into the middle of the conversation.
    ...kept.filter(isPending),
    ...[...added, ...kept.filter((message) => !isPending(message))].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    ),
  ];

  if (hasHole) return { pages: [firstPage], pageParams: [undefined] };

  return { ...data, pages: [firstPage, ...olderPages] };
};
