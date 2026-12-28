import type { MessageProps } from "./use-chat-pagination";
import type { InfiniteData } from "@tanstack/react-query";

export const PAGE_SIZE = 20;

/**
 * `createdAt` is set just before the row is written, so of two messages sent
 * together the older one can become visible last. Reading this far behind the
 * newest message picks it up.
 */
const OVERLAP_MS = 5000;

export type MessagePages = InfiniteData<MessageProps[], Date | undefined>;

/**
 * Page 0 outgrows `PAGE_SIZE` as messages arrive and are sent, so any page at
 * least that long may have older messages behind it.
 */
export const getNextMessagesParam = (page: MessageProps[]) =>
  page.length >= PAGE_SIZE ? page.at(-1)?.createdAt : undefined;

/**
 * The newest message in a list from the server. Not our own sends: the reply
 * to one says nothing about what the other person wrote just before it.
 */
export const getNewestListed = ({ pages: [page = []] }: MessagePages) =>
  page.find((message) => !message.unsynced);

/**
 * Where to read from to get what is new. A server timestamp, never the phone's
 * clock, which can be minutes off.
 *
 * @param overlap read a little before the newest message again.
 */
export const getCursor = (data: MessagePages, overlap: boolean) => {
  const newest = getNewestListed(data)?.createdAt;
  if (!newest || !overlap) return newest;

  // What is older than a full page 0 belongs to the next page
  const pageStart = getNextMessagesParam(data.pages[0] ?? [])?.getTime() ?? 0;

  return new Date(Math.max(newest.getTime() - OVERLAP_MS, pageStart));
};

const isPending = (message: MessageProps) => message.status !== undefined;

/** Puts new messages in page 0. The same object when all of them were there. */
export const addMessages = (
  data: MessagePages,
  messages: MessageProps[],
  newMessage: boolean,
): MessagePages => {
  const [page = [], ...olderPages] = data.pages;

  const ids = new Set(messages.map(({ id }) => id));
  const known = page.filter(({ id }) => ids.has(id));
  const isUnchanged =
    known.length === messages.length && !known.some((item) => item.unsynced);
  if (isUnchanged) return data;

  const marks = new Map(known.map((item) => [item.id, item.newMessage]));

  const updatedPage = [
    ...messages.map((message) => ({
      ...message,
      newMessage: marks.has(message.id) ? marks.get(message.id) : newMessage,
    })),
    ...page.filter(({ id }) => !ids.has(id)),
  ].sort(
    (a, b) =>
      // One that is still sending is dated by the phone, and always the newest
      Number(isPending(b)) - Number(isPending(a)) ||
      b.createdAt.getTime() - a.createdAt.getTime(),
  );

  return { ...data, pages: [updatedPage, ...olderPages] };
};

/**
 * React-query adds an older page to the pages it had when the request left,
 * which drops anything received or sent since. Add it to the current ones.
 */
export const landOlderPage = (
  current: MessagePages | undefined,
  landed: MessagePages,
): MessagePages => {
  if (!current || landed.pages.length <= current.pages.length) return landed;

  const olderPages = landed.pages.slice(current.pages.length);
  return { ...landed, pages: [...current.pages, ...olderPages] };
};
