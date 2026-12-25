/**
 * What it takes to get out of the error screen, and that nothing else does.
 *
 * Every component here renders `null`, so React DOM runs the real thing, error
 * boundaries and effects included, on a container that is barely a DOM node.
 */
import type { NetInfoState } from "@react-native-community/netinfo";

import type { Root } from "react-dom/client";

import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

import { router } from "expo-router";

import {
  QueryClient,
  QueryClientProvider,
  useSuspenseQuery,
} from "@tanstack/react-query";

import { observability } from "@/services/observability";

import { NetworkBoundary } from "./index";

let mockPathname = "/messages";
let mockRetry: (() => void) | undefined;
let mockReachable: boolean | null = true;
const mockNetInfoListeners = new Set<(state: NetInfoState) => void>();
const mockNetInfoState = () =>
  ({ isInternetReachable: mockReachable }) as NetInfoState;

type MockBoundaryProps = React.PropsWithChildren<{
  client: { captureError: (error: Error) => void };
  fallback: React.ComponentType<{ error: Error; reset: () => void }>;
}>;

jest.mock<Record<string, unknown>>("react-native", () => ({
  ActivityIndicator: () => null,
}));
jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { replace: jest.fn() },
  usePathname: () => mockPathname,
}));
// Tells every new listener the latest state at once, like the real one.
jest.mock<Record<string, unknown>>("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: {
    addEventListener: (listener: (state: NetInfoState) => void) => {
      mockNetInfoListeners.add(listener);
      listener(mockNetInfoState());
      return () => mockNetInfoListeners.delete(listener);
    },
  },
}));
// The published class is an ES module, which jest leaves alone in node_modules.
// Same contract: it holds on to the error until its own `reset` runs.
jest.mock<Record<string, unknown>>("magic-observability/expo", () => {
  const { Component, createElement } = require("react") as typeof React;

  return {
    ObservabilityBoundary: class extends Component<MockBoundaryProps> {
      state: { error: Error | null } = { error: null };
      static getDerivedStateFromError(error: Error) {
        return { error };
      }
      componentDidCatch(error: Error) {
        this.props.client.captureError(error);
      }
      reset = () => this.setState({ error: null });
      render() {
        const { error } = this.state;
        if (!error) return this.props.children;
        return createElement(this.props.fallback, { error, reset: this.reset });
      }
    },
  };
});
jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock<Record<string, unknown>>("react-native-unistyles", () => ({
  useUnistyles: () => ({ theme: { colors: {} } }),
}));
jest.mock<Record<string, unknown>>("@/components/Button", () => ({
  Button: ({ onPress }: { onPress: () => void }) => {
    const { useEffect } = require("react") as typeof React;
    useEffect(() => {
      mockRetry = onPress;
      return () => {
        mockRetry = undefined;
      };
    }, [onPress]);
    return null;
  },
}));
jest.mock<Record<string, unknown>>("./styles", () => {
  const Slot = ({ children }: React.PropsWithChildren) =>
    typeof children === "string" ? null : children;

  return {
    ContainedText: Slot,
    Container: Slot,
    Content: Slot,
    DisconnectedIllustration: Slot,
    ErrorIllustration: Slot,
    Title: Slot,
  };
});
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/observability", () => ({
  observability: { captureError: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/services/get-initial-route-name", () => ({
  getInitialRouteName: async () => "/swipe",
}));

const fetchMatches = jest.fn<Promise<string>, []>();
let isOnScreen = false;
let hasBug = false;

const Screen = () => {
  useSuspenseQuery({
    queryKey: ["matches"],
    queryFn: fetchMatches,
    retry: false,
  });

  if (hasBug) throw new Error("A bug in the screen");

  React.useEffect(() => {
    isOnScreen = true;
    return () => {
      isOnScreen = false;
    };
  }, []);

  return null;
};

const settle = (run: () => void) =>
  act(async () => {
    run();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

const tapRetry = () => settle(() => mockRetry?.());

const connection = (isReachable: boolean | null) =>
  settle(() => {
    mockReachable = isReachable;
    for (const listener of mockNetInfoListeners) listener(mockNetInfoState());
  });

let root: Root;

const openScreen = () => {
  const ownerDocument = { addEventListener: () => {}, nodeType: 9 };
  root = createRoot({
    addEventListener: () => {},
    nodeType: 1,
    ownerDocument,
    tagName: "DIV",
  } as unknown as Element);

  return settle(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <NetworkBoundary>
          <Screen />
        </NetworkBoundary>
      </QueryClientProvider>,
    ),
  );
};

beforeEach(() => {
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    // All that React DOM reads from it here.
    window: { HTMLIFrameElement: Object },
  });
  jest.spyOn(console, "error").mockImplementation(() => {});
  mockPathname = "/messages";
  mockReachable = true;
  hasBug = false;
  fetchMatches.mockReset().mockRejectedValue(new Error("Request failed"));
});

afterEach(() => settle(() => root.unmount()));

test("one tap on Retry asks again and brings the screen back", async () => {
  await openScreen();
  expect(isOnScreen).toBe(false);

  fetchMatches.mockResolvedValue("matches");
  await tapRetry();

  expect(fetchMatches).toHaveBeenCalledTimes(2);
  expect(isOnScreen).toBe(true);
  expect(router.replace).not.toHaveBeenCalled();
});

test("a server that keeps failing costs one request per tap", async () => {
  await openScreen();

  for (const requests of [2, 3, 4]) {
    // oxlint-disable-next-line no-await-in-loop -- One tap after the other.
    await tapRetry();
    expect(fetchMatches).toHaveBeenCalledTimes(requests);
    expect(mockRetry).toBeDefined();
  }
});

test("the screen comes back by itself once the phone is really online", async () => {
  mockReachable = false;
  await openScreen();
  expect(fetchMatches).toHaveBeenCalledTimes(1);

  await connection(null);
  expect(fetchMatches).toHaveBeenCalledTimes(1);

  fetchMatches.mockResolvedValue("matches");
  await connection(true);
  expect(fetchMatches).toHaveBeenCalledTimes(2);
  expect(isOnScreen).toBe(true);
});

test("a flapping connection costs one request per reconnect", async () => {
  await openScreen();

  for (const requests of [2, 3, 4]) {
    // oxlint-disable-next-line no-await-in-loop -- One reconnect after the other.
    await connection(false);
    // oxlint-disable-next-line no-await-in-loop -- One reconnect after the other.
    await connection(true);
    expect(fetchMatches).toHaveBeenCalledTimes(requests);
  }
});

test("a bug in the screen waits for a tap and always leaves a button", async () => {
  hasBug = true;
  fetchMatches.mockResolvedValue("matches");
  await openScreen();
  expect(observability.captureError).toHaveBeenCalledTimes(1);

  await connection(false);
  await connection(true);
  expect(observability.captureError).toHaveBeenCalledTimes(1);

  await tapRetry();
  expect(observability.captureError).toHaveBeenCalledTimes(2);
  expect(mockRetry).toBeDefined();

  hasBug = false;
  await tapRetry();
  expect(isOnScreen).toBe(true);
});

test("Retry on the root boundary leaves the splash picture behind", async () => {
  mockPathname = "/";
  await openScreen();
  await tapRetry();

  expect(router.replace).toHaveBeenCalledTimes(1);
  expect(router.replace).toHaveBeenCalledWith("/swipe");
});
