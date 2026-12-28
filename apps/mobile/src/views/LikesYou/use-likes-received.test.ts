import type { LikesReceived } from "./use-likes-received";
import type { InfiniteData } from "@tanstack/react-query";

import {
  getLikesCount,
  MAX_BADGE,
  removeDogFromCount,
  removeDogFromLikes,
} from "./use-likes-received";

jest.mock<Record<string, unknown>>("@/contexts/trpc-provider", () => ({
  api: {},
}));

const dog = (id: string) => ({ id, name: id }) as never;

const unlocked = (ids: string[], count = ids.length): LikesReceived => ({
  locked: false,
  count,
  items: ids.map(dog),
  nextCursor: null,
});

const pages = (...list: LikesReceived[]): InfiniteData<LikesReceived> => ({
  pages: list,
  pageParams: list.map(() => undefined),
});

test("reads the size of the list off the first page", () => {
  const listed = pages(unlocked(["a", "b"], 7));
  const locked = pages({ locked: true, count: 3, previewCount: 0 });

  expect(getLikesCount(undefined)).toBe(0);
  expect(getLikesCount(listed)).toBe(7);
  expect(getLikesCount(locked)).toBe(3);
});

test("drops an answered dog from its page and takes one off every count", () => {
  const data = pages(unlocked(["a", "b"], 3), unlocked(["c"], 3));

  const next = removeDogFromLikes(data, "b");

  const idsByPage = next?.pages.map((page) =>
    page.locked ? [] : page.items.map((item) => item.id),
  );

  expect(next?.pages.map((page) => page.count)).toStrictEqual([2, 2]);
  expect(idsByPage).toStrictEqual([["a"], ["c"]]);
});

test("leaves the cache alone for a dog that is not listed", () => {
  const data = pages(unlocked(["a"], 1));

  expect(removeDogFromLikes(data, "zzz")).toBe(data);
  expect(removeDogFromLikes(undefined, "a")).toBeUndefined();
});

test("never touches a locked page, which has no dogs to remove", () => {
  const data = pages({ locked: true, count: 2, previewCount: 0 });

  expect(removeDogFromLikes(data, "a")).toBe(data);
});

test("leaves a badge past 99 alone, since the server stopped counting there", () => {
  const over = { count: MAX_BADGE + 1 };

  expect(removeDogFromCount(over)).toBe(over);
  expect(removeDogFromCount({ count: MAX_BADGE })).toStrictEqual({ count: 98 });
});

test("takes one off the badge count, never below zero", () => {
  expect(removeDogFromCount({ count: 3 })).toStrictEqual({ count: 2 });
  expect(removeDogFromCount({ count: 0 })).toStrictEqual({ count: 0 });
  expect(removeDogFromCount(undefined)).toBeUndefined();
});
