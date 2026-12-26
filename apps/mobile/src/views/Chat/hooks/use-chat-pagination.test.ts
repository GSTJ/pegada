import type { MessagePages } from "./message-pages";
import type { MessageProps } from "./use-chat-pagination";
import type * as ReactQuery from "@tanstack/react-query";

import {
  focusManager,
  InfiniteQueryObserver,
  onlineManager,
} from "@tanstack/react-query";

import { queryClient } from "@/services/query-client";

import { useChatPagination } from "./use-chat-pagination";

type Input = { limit?: number; gt?: Date; lt?: Date };

let mockMessages: MessageProps[] = [];
let mockCalls: Input[] = [];
let mockOutage = false;
let mockLatency = 0;
let mockUnmount: (() => void) | undefined;

jest.mock<Record<string, unknown>>("react", () => ({
  ...jest.requireActual("react"),
  useEffect: (effect: () => () => void) => {
    mockUnmount = effect();
  },
}));

jest.mock<Record<string, unknown>>("expo-router", () => ({
  useLocalSearchParams: () => ({ matchId: "match", dogId: "them" }),
}));

jest.mock<Record<string, unknown>>("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useSuspenseInfiniteQuery: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/services/query-client", () => {
  const { QueryClient } = jest.requireActual<typeof ReactQuery>(
    "@tanstack/react-query",
  );
  return { queryClient: new QueryClient() };
});

jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));

/** The API: newest first, `gt` and `lt` exclusive, ten unless told. */
const mockApi = async (input: Input) => {
  mockCalls.push(input);
  if (mockOutage) throw new Error("connection dropped");
  const answer = mockMessages
    .filter(({ createdAt }) => !input.gt || createdAt > input.gt)
    .filter(({ createdAt }) => !input.lt || createdAt < input.lt)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, input.limit ?? 10);
  if (mockLatency > 0) {
    await new Promise((resolve) => {
      setTimeout(resolve, mockLatency);
    });
  }
  return answer;
};

/** Through react-query like tRPC's, so equal requests in flight are one. */
const mockFetch = async (input: Input) =>
  queryClient.fetchQuery({
    queryKey: ["allByMatch", input],
    queryFn: async () => mockApi(input),
  });

jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => ({
    message: { allByMatch: { fetch: mockFetch } },
    match: { getAll: { setData: jest.fn() } },
  }),
}));

const { useSuspenseInfiniteQuery } = jest.requireMock<
  Record<string, jest.Mock>
>("@tanstack/react-query");

const MINUTE = 60_000;
const SERVER_NOW = Date.parse("2026-01-01T12:00:00Z");

let observer: InfiniteQueryObserver | undefined;
let stopObserving: (() => void) | undefined;

const settle = () => jest.advanceTimersByTimeAsync(0);

/** Renders the hook once, on top of a real query observer. */
const render = () => {
  useSuspenseInfiniteQuery?.mockImplementation((options) => {
    observer ??= new InfiniteQueryObserver(queryClient, options);
    stopObserving ??= observer.subscribe(() => undefined);
    return observer.getCurrentResult();
  });
  mockUnmount?.();
  return useChatPagination();
};

const close = () => {
  mockUnmount?.();
  mockUnmount = undefined;
  stopObserving?.();
  stopObserving = undefined;
  observer = undefined;
};

const add = (count: number, extra: Partial<MessageProps> = {}) => {
  const start = mockMessages.length;
  for (let i = 0; i < count; i += 1) {
    mockMessages.push({
      id: `m${start + i}`,
      content: "",
      createdAt: new Date(SERVER_NOW + (start + i) * 1000),
      deletedAt: null,
      senderId: "them",
      receiverId: "me",
      matchId: "match",
      ...extra,
    });
  }
};

/** Read before `render`, which closes the chat first and clears the marks. */
const countMarkedNew = () =>
  queryClient
    .getQueryData<MessagePages>(["messages", "match"])
    ?.pages.flat()
    .filter((message) => message.newMessage).length;

const ids = (messages: MessageProps[]) => messages.map(({ id }) => id);

/** Loads up to `pages` older pages, one after the other. */
const scrollUp = async (pages: number): Promise<void> => {
  if (pages <= 0 || !observer?.getCurrentResult().hasNextPage) return;
  await observer.fetchNextPage();
  await scrollUp(pages - 1);
};

/** Opens a chat with `history` messages and scrolls up through `pages`. */
const open = async (history: number, pages: number) => {
  add(history);
  render();
  await settle();
  await scrollUp(pages - 1);
  render();
  mockCalls = [];
};

beforeEach(() => {
  jest.useFakeTimers({ now: SERVER_NOW });
  mockMessages = [];
  mockCalls = [];
  mockOutage = false;
  mockLatency = 0;
  queryClient.mount();
});

afterEach(() => {
  close();
  queryClient.unmount();
  queryClient.clear();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  jest.useRealTimers();
});

const triggers = {
  "the chat is reopened": async () => {
    close();
    await jest.advanceTimersByTimeAsync(MINUTE);
    add(1);
    mockCalls = [];
    render();
  },
  "the app is back in the foreground": async () => {
    focusManager.setFocused(false);
    add(1);
    focusManager.setFocused(true);
  },
  "the connection is back": async () => {
    onlineManager.setOnline(false);
    add(1);
    onlineManager.setOnline(true);
  },
};

test.each(Object.entries(triggers))(
  "sends one request, not one per page, when %s",
  async (_name, trigger) => {
    await open(300, 10);

    await trigger();
    await settle();

    expect(mockCalls).toHaveLength(1);
    // The slide-in is for messages that arrive in front of you
    expect(countMarkedNew()).toBe(0);
    expect(ids(render().messages)).toStrictEqual(ids(mockMessages.slice(100)));
  },
);

test("opens a chat with one request", async () => {
  add(60);
  render();
  await settle();
  render();
  await settle();

  expect(mockCalls).toHaveLength(1);
});

test("leaves nothing behind when a logout closes the chat", async () => {
  await open(60, 1);

  queryClient.clear();
  close();

  expect(queryClient.getQueryData(["messages", "match"])).toBeUndefined();
});

test("fills an empty chat without downloading all of its history", async () => {
  await open(0, 1);

  add(250);
  await jest.advanceTimersByTimeAsync(5000);

  expect(mockCalls).toHaveLength(1);
  const { messages, hasNextPage } = render();
  expect(ids(messages)).toStrictEqual(ids(mockMessages.slice(150)));
  expect(hasNextPage).toBe(true);
});

test.each([
  ["fast", 5 * MINUTE],
  ["slow", -5 * MINUTE],
])("polls every message with a %s phone clock", async (_name, skew) => {
  jest.setSystemTime(SERVER_NOW + 40_000 + skew);
  await open(40, 1);

  // More than the ten the API returns when nobody sends a limit
  add(15);
  await jest.advanceTimersByTimeAsync(5000);

  expect(countMarkedNew()).toBe(15);
  expect(ids(render().messages)).toStrictEqual(ids(mockMessages.slice(20)));
});

test("keeps your place after more messages than one answer holds", async () => {
  await open(100, 3);

  focusManager.setFocused(false);
  add(150);
  focusManager.setFocused(true);
  await settle();

  expect(mockCalls).toHaveLength(2);
  expect(ids(render().messages)).toStrictEqual(ids(mockMessages.slice(40)));
});

test("tries again at the next poll when the catch-up fails", async () => {
  await open(300, 10);

  mockOutage = true;
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  add(15);
  await settle();
  mockOutage = false;
  await jest.advanceTimersByTimeAsync(5000);

  const [failed, retry] = mockCalls;
  expect(retry).toStrictEqual(failed);
  expect(ids(render().messages)).toStrictEqual(ids(mockMessages.slice(100)));
});

test("keeps polling while the catch-up hangs", async () => {
  await open(300, 10);

  mockLatency = 60_000;
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await settle();
  mockLatency = 0;
  add(1);
  await jest.advanceTimersByTimeAsync(5000);

  expect(ids(render().messages)).toStrictEqual(ids(mockMessages.slice(100)));
});

test("still loads older messages after a new one arrives", async () => {
  await open(60, 1);

  add(1);
  await jest.advanceTimersByTimeAsync(5000);

  expect(render().hasNextPage).toBe(true);
});

test("keeps a new message when an older page lands after it", async () => {
  await open(60, 1);

  mockLatency = 1000;
  const olderPage = observer?.fetchNextPage();
  await settle();
  mockLatency = 0;
  focusManager.setFocused(false);
  add(1);
  focusManager.setFocused(true);
  await jest.advanceTimersByTimeAsync(1000);
  await olderPage;

  expect(ids(render().messages)).toStrictEqual(ids(mockMessages.slice(20)));
});

test("picks up a message that becomes visible after a newer one", async () => {
  await open(20, 1);

  add(2);
  const late = mockMessages.splice(20, 1);
  await jest.advanceTimersByTimeAsync(5000);
  mockMessages.splice(20, 0, ...late);
  await jest.advanceTimersByTimeAsync(5000);

  expect(ids(render().messages)).toStrictEqual(ids(mockMessages));
});

test("empties the chat when the other person deleted their account", async () => {
  await open(60, 3);

  focusManager.setFocused(false);
  mockMessages = [];
  focusManager.setFocused(true);
  await settle();

  expect(render().messages).toStrictEqual([]);
});

test("asks an idle chat for nothing it already has", async () => {
  await open(60, 1);
  await jest.advanceTimersByTimeAsync(20_000);

  expect(mockCalls.at(-1)?.gt).toStrictEqual(mockMessages.at(-1)?.createdAt);
});
