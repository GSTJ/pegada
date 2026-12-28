import type { MessageProps } from "./use-chat-pagination";

import { addMessages, getCursor } from "./message-pages";

const T0 = Date.parse("2026-01-01T12:00:00Z");

/** `at` is in seconds, so `message(5)` is newer than `message(4)`. */
const message = (at: number, extra: Partial<MessageProps> = {}) =>
  ({
    id: `m${at}`,
    createdAt: new Date(T0 + at * 1000),
    ...extra,
  }) as MessageProps;

const cache = (page: MessageProps[]) => ({
  pages: [page],
  pageParams: [undefined],
});

const ids = (page: MessageProps[] = []) => page.map(({ id }) => id);

test("does not read from our own send, which can hide one just before it", () => {
  const own = message(1010, { unsynced: true });
  const data = cache([own, message(1000)]);

  expect(getCursor(data, false)).toStrictEqual(message(1000).createdAt);
});

test("never reads into the next page", () => {
  const page = Array.from({ length: 20 }, (_, i) => message(1000 - i / 10));

  expect(getCursor(cache(page), true)).toStrictEqual(page.at(-1)?.createdAt);
});

test("keeps one copy of our message when a poll lists it before send does", () => {
  const own = message(4, { unsynced: true, newMessage: true });
  const data = cache([own, message(4), message(3)]);

  const { pages } = addMessages(data, [message(4)], true);

  expect(ids(pages[0])).toStrictEqual(["m4", "m3"]);
});

test("reads from our own message once a list includes it", () => {
  const own = message(4, { unsynced: true });

  const updated = addMessages(cache([own, message(3)]), [message(4)], true);

  expect(getCursor(updated, false)).toStrictEqual(message(4).createdAt);
});

test("keeps a message that is still sending last, whatever the phone says", () => {
  const pending = message(-300, {
    id: "pending",
    status: "loading" as MessageProps["status"],
    unsynced: true,
  });
  const data = cache([pending, message(3)]);

  const { pages } = addMessages(data, [message(4)], true);

  expect(ids(pages[0])).toStrictEqual(["pending", "m4", "m3"]);
});

test("marks only what was not there as new, and keeps both of a tie", () => {
  const twin = message(3, { id: "twin" });
  const data = cache([message(3), message(2)]);

  const updated = addMessages(data, [twin, message(3)], true);

  expect(ids(updated.pages[0])).toStrictEqual(["twin", "m3", "m2"]);
  expect(updated.pages[0]?.map((item) => item.newMessage)).toStrictEqual([
    true,
    undefined,
    undefined,
  ]);
  expect(addMessages(updated, [twin, message(3)], true)).toBe(updated);
});
