import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { initI18n } from "@pegada/shared/i18n/i18n";
import { createInstance } from "i18next";

import { showLikeLimitReached } from "./index";

/**
 * The sheet that opens when the server refuses a like. Two things matter and
 * both are pinned here: the paywall is one tap away and is pushed before the
 * sheet leaves (no timer hop), and the other way out says how long the wait
 * is, live.
 *
 * Rendering goes through `react-dom/server` like the other suites in this
 * package, so the React Native pieces are stubbed and the two pressables park
 * their handlers where a test can reach them. Copy comes from the shipped
 * resources through a real i18next instance, so a missing key fails here.
 */

const mockHandlers = new Map<string, () => void>();
const mockHide = jest.fn();
const mockCalls: string[] = [];
let mockRender: (() => React.ReactNode) | undefined;
let mockTimeLeft = "05:32";
// oxlint-disable-next-line no-unassigned-vars -- set in beforeAll, read by the hoisted react-i18next factory.
let mockT: (key: string, options?: Record<string, unknown>) => string;

jest.mock<Record<string, unknown>>("expo-router", () => ({
  useRouter: () => ({
    push: (...args: unknown[]) => {
      mockCalls.push("push");
      return mockPush(...args);
    },
  }),
  router: { push: jest.fn() },
}));
const mockPush = jest.fn();

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: mockT }),
}));

jest.mock<Record<string, unknown>>("react-native", () => {
  const { createElement } = require("react") as typeof React;

  return {
    View: ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children),
  };
});

jest.mock<Record<string, unknown>>("react-native-magic-modal", () => ({
  magicModal: {
    show: (render: () => React.ReactNode) => {
      mockRender = render;
    },
  },
  useMagicModal: () => ({
    hide: (...args: unknown[]) => {
      mockCalls.push("hide");
      return mockHide(...args);
    },
  }),
}));

jest.mock<Record<string, unknown>>("@/components/DefaultModal/styles", () => {
  const { createElement } = require("react") as typeof React;
  const passthrough =
    (tag: string) =>
    ({ children }: { children?: React.ReactNode }) =>
      createElement(tag, null, children);

  return {
    Description: passthrough("p"),
    Title: passthrough("h1"),
    OkButton: ({
      children,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      onPress: () => void;
      testID: string;
    }) => {
      mockHandlers.set(testID, onPress);
      return createElement("button", { type: "button" }, children);
    },
  };
});

jest.mock<Record<string, unknown>>(
  "@/components/LikeLimitReached/styles",
  () => {
    const { createElement } = require("react") as typeof React;
    const passthrough = ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children);

    return {
      Container: passthrough,
      PinnedCloseButton: passthrough,
      WaitButton: ({
        children,
        onPress,
        testID,
      }: {
        children?: React.ReactNode;
        onPress: () => void;
        testID: string;
      }) => {
        mockHandlers.set(testID, onPress);
        return createElement("button", { type: "button" }, children);
      },
      styles: {
        container: {},
        header: {},
        waitButton: {},
        pinnedCloseButton: {},
      },
    };
  },
);

jest.mock<Record<string, unknown>>(
  "@/components/LikeLimitReached/use-countdown",
  () => ({
    useCountdown: () => mockTimeLeft,
    ZERO_TIME_LEFT: "00:00",
  }),
);

jest.mock<Record<string, unknown>>("@/components/Picker/styles", () => ({
  CloseIcon: () => null,
  styles: { closeIcon: {} },
}));

jest.mock<Record<string, unknown>>("@/components/text", () => {
  const { createElement } = require("react") as typeof React;

  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      createElement("span", null, children),
  };
});

jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { track: jest.fn() },
}));

jest.mock<Record<string, unknown>>("@/services/free-daily-like-limit", () => ({
  getFreeDailyLikeLimit: () => 10,
}));

jest.mock<Record<string, unknown>>("@/types/scene-name", () => ({
  SceneName: { UpgradeWall: "/upgrade-wall" },
}));

beforeAll(async () => {
  const i18n = createInstance();
  await initI18n(i18n);
  // The typed `t` only takes keys it can see, and the mock hands it any string.
  const translate = i18n.t as unknown as (
    key: string,
    options?: Record<string, unknown>,
  ) => string;
  mockT = (key, options) => translate(key, options);
});

beforeEach(() => {
  mockHandlers.clear();
  mockCalls.length = 0;
  mockHide.mockClear();
  mockPush.mockClear();
  mockTimeLeft = "05:32";
  mockRender = undefined;
});

const open = () => {
  void showLikeLimitReached({
    likeLimit: 10,
    likeLimitResetAt: new Date(Date.now() + 60_000),
  });

  if (!mockRender) throw new Error("the sheet was never shown");

  return renderToStaticMarkup(<>{mockRender()}</>);
};

test("frames the limit as what the person did, not what they are denied", () => {
  const html = open();

  expect(html).toContain("You liked 10 dogs today");
  expect(html).not.toMatch(/limit|wait or/i);
});

test("offers Premium as the primary action and the live wait as the other", () => {
  const html = open();

  expect(html).toContain("Keep swiping with Premium");
  expect(html).toContain("Or wait 05:32");
  expect(mockHandlers.has("like-limit-premium")).toBe(true);
  expect(mockHandlers.has("like-limit-wait")).toBe(true);
});

test("one tap on Premium pushes the paywall and then dismisses, with no timer between", () => {
  jest.useFakeTimers();
  open();

  mockHandlers.get("like-limit-premium")?.();

  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/upgrade-wall",
    params: { trigger: "like_limit" },
  });
  expect(mockHide).toHaveBeenCalledTimes(1);
  // Pushed first, so the paywall is already on its way when the sheet leaves.
  expect(mockCalls).toStrictEqual(["push", "hide"]);
  // Nothing was deferred: the screen is on its way without a clock running.
  expect(jest.getTimerCount()).toBe(0);
  jest.useRealTimers();
});

test("waiting just dismisses the sheet", () => {
  open();

  mockHandlers.get("like-limit-wait")?.();

  expect(mockHide).toHaveBeenCalledTimes(1);
  expect(mockPush).not.toHaveBeenCalled();
});

test("follows the countdown as it ticks", () => {
  mockTimeLeft = "00:59";

  expect(open()).toContain("Or wait 00:59");
});
