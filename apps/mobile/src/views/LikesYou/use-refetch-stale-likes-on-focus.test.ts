import type { InvalidateQueryFilters } from "@tanstack/react-query";

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
  useQuery,
} from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";

import { api } from "@/contexts/trpc-provider";
import { markLikesStale } from "@/views/LikesYou/likes-staleness";
import { useRefetchStaleLikesOnFocus } from "@/views/LikesYou/use-refetch-stale-likes-on-focus";

jest.mock<Record<string, unknown>>("@/contexts/trpc-provider", () => ({
  api: jest.requireActual("@trpc/react-query").createTRPCReact(),
}));

// React Query decides at import time that no `window` means a server, and a
// server never marks anything stale. react-dom wants `HTMLIFrameElement` on it.
jest.mock<Record<string, unknown>>("@tanstack/react-query", () => {
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    // Any constructor that nothing here is an instance of.
    window: { HTMLIFrameElement: WeakSet },
  });
  return jest.requireActual("@tanstack/react-query");
});

// The real `useFocusEffect`, on a navigation object this test drives.
jest.mock<Record<string, unknown>>("expo-router", () =>
  jest.requireActual("expo-router/build/useFocusEffect"),
);

const mockListeners = { focus: new Set<() => void>(), blur: new Set() };
const mockNavigation = {
  isFocused: () => true,
  addListener: (event: "focus" | "blur", listener: () => void) => {
    mockListeners[event].add(listener);
    return () => mockListeners[event].delete(listener);
  },
};

jest.mock<Record<string, unknown>>("expo-router/build/useNavigation", () => ({
  useNavigation: () => mockNavigation,
}));
jest.mock<Record<string, unknown>>(
  "expo-router/build/link/useLoadedNavigation",
  () => ({ useOptionalNavigation: () => mockNavigation }),
);

const STALE_MS = 15_000;
const queryKey = getQueryKey(api.likes.received, undefined, "infinite");

// The hook renders nothing, so react-dom needs no more of a DOM than this.
const container = {
  nodeType: 1,
  tagName: "DIV",
  namespaceURI: "http://www.w3.org/1999/xhtml",
  addEventListener: () => undefined,
  ownerDocument: { nodeType: 9, addEventListener: () => undefined },
} as unknown as Element;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

const blur = () =>
  act(async () => {
    for (const listener of mockListeners.blur as Set<() => void>) listener();
  });

/** A deck swipe being answered, as the saga reports it. */
const swipeAnswered = (client: QueryClient) =>
  act(async () => {
    const received = {
      invalidate: (_input: unknown, filters?: InvalidateQueryFilters) =>
        client.invalidateQueries({
          ...filters,
          queryKey: getQueryKey(api.likes.received),
        }),
    };
    markLikesStale(received as unknown as Parameters<typeof markLikesStale>[0]);
  });

const focus = () =>
  act(async () => {
    for (const listener of mockListeners.blur as Set<() => void>) listener();
    for (const listener of mockListeners.focus) listener();
  });

/** A mounted screen with loaded data and a server that can be told to fail. */
const openScreen = async () => {
  const server = { failing: false, hanging: false, calls: 0 };
  const queryFn = async () => {
    server.calls += 1;
    if (server.hanging) {
      // Never settles.
      await new Promise(() => {});
    }
    if (server.failing) throw new Error("boom");
    return server.calls;
  };

  const client = new QueryClient();
  const options = { queryKey, queryFn, staleTime: STALE_MS, retry: false };
  client.setQueryData(queryKey, 0);

  const Screen = () => {
    // Re-renders on every state change, the way the list does.
    const query = useQuery(options);
    void [query.data, query.isFetching, query.isStale, query.errorUpdatedAt];
    useRefetchStaleLikesOnFocus();
    return null;
  };

  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(QueryClientProvider, { client }, createElement(Screen)),
    );
  });

  return {
    server,
    client,
    options,
    close: () => act(async () => root.unmount()),
  };
};

test("does not refetch while the screen just stays open", async () => {
  const screen = await openScreen();

  await advance(STALE_MS * 4);
  expect(screen.server.calls).toBe(0);

  await screen.close();
});

test("coming back refetches once when stale, and not when fresh", async () => {
  const screen = await openScreen();

  await focus();
  expect(screen.server.calls).toBe(0);

  await advance(STALE_MS + 1);
  await focus();
  expect(screen.server.calls).toBe(1);

  await focus();
  expect(screen.server.calls).toBe(1);

  await screen.close();
});

test("a failed refetch is not retried until the next focus", async () => {
  const screen = await openScreen();
  screen.server.failing = true;

  await advance(STALE_MS + 1);
  await focus();
  await advance(60_000);
  expect(screen.server.calls).toBe(1);

  // Other observers of the list do not change that.
  const unsubscribe = new QueryObserver(screen.client, {
    ...screen.options,
    enabled: false,
  }).subscribe(() => undefined);
  await advance(60_000);
  expect(screen.server.calls).toBe(1);

  await focus();
  expect(screen.server.calls).toBe(2);

  unsubscribe();
  await screen.close();
});

test("a swipe elsewhere waits for the screen to get focus", async () => {
  const screen = await openScreen();
  await blur();

  await swipeAnswered(screen.client);
  expect(screen.server.calls).toBe(0);

  await focus();
  expect(screen.server.calls).toBe(1);

  await screen.close();
});

test("a swipe answered after the screen got focus refetches at once", async () => {
  const screen = await openScreen();

  await swipeAnswered(screen.client);
  await advance(60_000);
  expect(screen.server.calls).toBe(1);

  await screen.close();
});

test("a request already on the wire is sent again", async () => {
  const screen = await openScreen();
  await blur();
  screen.server.hanging = true;
  await act(async () => {
    void screen.client.refetchQueries({ queryKey });
  });

  await swipeAnswered(screen.client);
  expect(screen.server.calls).toBe(2);

  await screen.close();
});
