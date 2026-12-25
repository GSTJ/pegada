import type { MessagePages } from "./message-sync";
import type { MessageProps } from "./use-chat-pagination";

import {
  applySync,
  getNextMessagesParam,
  planSync,
  SYNC_LIMIT,
} from "./message-sync";

const T0 = Date.parse("2026-01-01T12:00:00Z");

/** `at` is in seconds, so `message(5)` is newer than `message(4)`. */
const message = (at: number, extra: Partial<MessageProps> = {}) =>
  ({
    id: `m${at}`,
    content: `message ${at}`,
    createdAt: new Date(T0 + at * 1000),
    deletedAt: null,
    senderId: "them",
    receiverId: "me",
    matchId: "match",
    ...extra,
  }) as MessageProps;

/** Newest first, like the API: `range(3, 1)` is 3, 2, 1. */
const range = (newest: number, oldest: number) =>
  Array.from({ length: newest - oldest + 1 }, (_, i) => message(newest - i));

const cache = (...pages: MessageProps[][]): MessagePages => ({
  pages,
  pageParams: pages.map(() => undefined),
});

const ids = (page: MessageProps[] = []) => page.map(({ id }) => id);

const poll = { catchUp: false, isQuiet: false };
const catchUp = { catchUp: true, isQuiet: false };

describe("planSync", () => {
  it("polls from the newest message the server listed, not our own send", () => {
    // Theirs, written at 1005, is still unseen when our send comes back.
    const own = message(1010, { id: "own", unsynced: true });
    const data = cache([own, ...range(1000, 900)]);

    const { gt } = planSync(data, { catchUp: false, isQuiet: true });

    expect(gt).toStrictEqual(message(1000).createdAt);
  });

  it("reads a little behind the cursor until the chat goes quiet", () => {
    const data = cache(range(1000, 900));

    const { gt } = planSync(data, poll);

    expect(gt).toStrictEqual(message(990).createdAt);
  });

  it("asks a catch-up for the newest page again, whatever is loaded", () => {
    const data = cache(range(1000, 901), range(900, 881));

    const { gt, expectedIds } = planSync(data, catchUp);

    expect(gt?.getTime()).toBe(message(981).createdAt.getTime() - 1);
    expect([...expectedIds]).toStrictEqual(ids(range(1000, 981)));
  });

  it("asks for everything when the chat is empty", () => {
    expect(planSync(cache([]), catchUp).gt).toBeUndefined();
  });
});

describe("applySync", () => {
  const sync = (
    data: MessagePages,
    answer: MessageProps[],
    options = catchUp,
  ) => applySync(data, answer, planSync(data, options));

  it("adds what is new to the first page and leaves the others alone", () => {
    const data = cache(range(40, 21), range(20, 1));

    const updated = sync(data, range(42, 21));

    expect(ids(updated.pages[0])).toStrictEqual(ids(range(42, 21)));
    expect(updated.pages[1]).toBe(data.pages[1]);
  });

  it("returns the same object when there is nothing new", () => {
    const data = cache(range(40, 21));

    expect(sync(data, range(40, 21))).toBe(data);
    expect(sync(data, range(40, 31), poll)).toBe(data);
  });

  it("marks polled messages as new, and nothing after a catch-up", () => {
    const polled = sync(cache(range(3, 1)), range(4, 1), poll);
    expect(polled.pages[0]?.map((item) => item.newMessage)).toStrictEqual([
      true,
      undefined,
      undefined,
      undefined,
    ]);

    const caughtUp = sync(polled, range(5, 1));
    expect(caughtUp.pages[0]?.some((item) => item.newMessage)).toBe(false);
  });

  it("starts over when more arrived than fits in one answer", () => {
    const data = cache(range(40, 21), range(20, 1));
    const answer = range(200, 200 - SYNC_LIMIT + 1);

    const updated = sync(data, answer);

    expect(updated.pages.map(ids)).toStrictEqual([ids(answer)]);
    expect(updated.pageParams).toStrictEqual([undefined]);
  });

  it("keeps the history when a full answer reaches a message we have", () => {
    const data = cache(range(40, 21), range(20, 1));
    const answer = range(139, 40).slice(0, SYNC_LIMIT);
    const reaching = range(138, 39);

    expect(sync(data, answer).pages).toHaveLength(1);
    expect(sync(data, reaching).pages).toHaveLength(2);
    expect(ids(sync(data, reaching).pages[0])).toStrictEqual(
      ids(range(138, 21)),
    );
  });

  it("hides a deleted message without making the page look short", () => {
    const data = cache(range(20, 1));
    const answer = range(20, 1).filter(({ id }) => id !== "m7");

    const updated = sync(data, answer);

    const deleted = updated.pages[0]?.filter((item) => item.deletedAt);
    expect(ids(deleted)).toStrictEqual(["m7"]);
    expect(getNextMessagesParam(updated.pages[0] ?? [])).toBeDefined();
  });

  it("does not take a message that arrived meanwhile for a deleted one", () => {
    const before = cache(range(20, 1));
    const request = planSync(before, catchUp);
    const meanwhile = cache(range(21, 1));

    expect(applySync(meanwhile, range(20, 1), request)).toBe(meanwhile);
  });

  it("keeps messages that share a timestamp, once each", () => {
    const twin = message(3, { id: "twin" });
    const data = cache(range(3, 1));

    const updated = sync(data, [twin, ...range(3, 1)], poll);
    expect(ids(updated.pages[0])).toStrictEqual(["twin", "m3", "m2", "m1"]);
    expect(sync(updated, [twin, ...range(3, 1)], poll)).toBe(updated);
  });

  it("merges our own message when a poll listed it before send returned", () => {
    const own = message(4, { unsynced: true, newMessage: true });
    const data = cache([own, message(4), ...range(3, 1)]);

    const updated = sync(data, range(4, 1), poll);

    expect(ids(updated.pages[0])).toStrictEqual(["m4", "m3", "m2", "m1"]);
    expect(updated.pages[0]?.[0]?.unsynced).toBeUndefined();
  });

  it("keeps a message that is still sending last, whatever the phone says", () => {
    const pending = message(-300, {
      id: "pending",
      status: "loading" as MessageProps["status"],
      unsynced: true,
    });
    const data = cache([pending, ...range(3, 1)]);

    const updated = sync(data, range(4, 1));

    expect(ids(updated.pages[0])).toStrictEqual([
      "pending",
      "m4",
      "m3",
      "m2",
      "m1",
    ]);
  });
});
