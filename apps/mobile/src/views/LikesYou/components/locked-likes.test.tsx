import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { router } from "expo-router";

import { SceneName } from "@/types/scene-name";

import { LOCKED_TILE_COLORS, LockedLikes } from "./locked-likes";

/**
 * The locked state is where the paywall is enforced on screen: the real count,
 * one stock tile per count the server sent, and a way to the paywall tagged with why.
 * Rendering goes through `react-dom/server`, matching the other suites here, so
 * every RN-flavoured import is stubbed and `Button` parks its `onPress`.
 */
const mockHandlers = new Map<string, () => void>();

jest.mock<Record<string, unknown>>("react-native", () => {
  const { createElement } = require("react") as typeof React;
  const box = ({
    children,
    accessibilityLabel,
  }: {
    children?: React.ReactNode;
    accessibilityLabel?: string;
  }) => createElement("div", { "data-label": accessibilityLabel }, children);

  return { View: box, ScrollView: box };
});

jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { push: jest.fn() },
}));

jest.mock<Record<string, unknown>>("../styles", () => ({
  styles: new Proxy({}, { get: () => ({}) }),
}));

jest.mock<Record<string, unknown>>("@/components/Button", () => {
  const { createElement } = require("react") as typeof React;

  return {
    Button: ({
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

jest.mock<Record<string, unknown>>("@/components/text", () => {
  const { createElement } = require("react") as typeof React;

  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      createElement("span", null, children),
  };
});

jest.mock<Record<string, unknown>>("@/assets/images/Premium.svg", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number; name?: string }) =>
      options ? `${key}|${options.count ?? ""}|${options.name ?? ""}` : key,
  }),
}));

const push = jest.mocked(router.push);

beforeEach(() => mockHandlers.clear());

test("states the real count, with the dog's first name", () => {
  const markup = renderToStaticMarkup(
    <LockedLikes count={12} previewCount={0} name="Rex" />,
  );

  expect(markup).toContain("likesYou.headline|12|Rex");
});

test("shows one stock tile per preview it was told to draw, and no more", () => {
  const markup = renderToStaticMarkup(
    <LockedLikes count={40} previewCount={2} name="Rex" />,
  );

  expect(markup.match(/data-label="likesYou.lockedTile"/g)).toHaveLength(2);
  // 40 likes, 2 tiles: the grid is never fuller than what the server sent.
  expect(markup).toContain("likesYou.headline|40|Rex");
});

test("draws no tile for a zero count", () => {
  const markup = renderToStaticMarkup(
    <LockedLikes count={0} previewCount={0} name="Rex" />,
  );

  expect(markup).not.toContain("likesYou.lockedTile");
});

test("paints tiles from the fixed palette, the same every render", () => {
  const first = renderToStaticMarkup(
    <LockedLikes count={3} previewCount={3} name="Rex" />,
  );
  const second = renderToStaticMarkup(
    <LockedLikes count={3} previewCount={3} name="Rex" />,
  );

  expect(first).toBe(second);
  expect(LOCKED_TILE_COLORS).toHaveLength(6);
  for (const color of LOCKED_TILE_COLORS) {
    expect(color).toMatch(/^#[\dA-F]{6}$/);
  }
});

test("opens the paywall with the likes_you trigger", () => {
  renderToStaticMarkup(<LockedLikes count={3} previewCount={0} name="Rex" />);

  mockHandlers.get("likes-you-unlock")?.();

  expect(push).toHaveBeenCalledWith({
    pathname: SceneName.UpgradeWall,
    params: { trigger: "likes_you" },
  });
});
