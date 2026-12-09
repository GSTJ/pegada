import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { router } from "expo-router";

import { SceneName } from "@/types/scene-name";

import { LockedLikes } from "./locked-likes";

/**
 * The locked state is where the paywall is enforced on screen: the real count,
 * one tile per colour the server sent, and a way to the paywall tagged with why.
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
  Picture: ({ placeholder }: { placeholder: { blurhash: string } }) => {
    const { createElement } = require("react") as typeof React;
    return createElement("i", { "data-blurhash": placeholder.blurhash });
  },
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
    <LockedLikes count={12} previews={[]} name="Rex" />,
  );

  expect(markup).toContain("likesYou.headline|12|Rex");
});

test("shows one blurred tile per colour it was sent, and no more", () => {
  const previews = [{ blurhash: "00HV6n" }, { blurhash: "00abcd" }];

  const markup = renderToStaticMarkup(
    <LockedLikes count={40} previews={previews} name="Rex" />,
  );

  expect(markup.match(/data-blurhash/g)).toHaveLength(2);
  expect(markup.match(/data-label="likesYou.lockedTile"/g)).toHaveLength(2);
  expect(markup).toContain('data-blurhash="00HV6n"');
  // 40 likes, 2 tiles: the grid is never fuller than what the server sent.
  expect(markup).toContain("likesYou.headline|40|Rex");
});

test("draws a plain tile when a photo had no colour to give", () => {
  const markup = renderToStaticMarkup(
    <LockedLikes count={1} previews={[{ blurhash: null }]} name="Rex" />,
  );

  expect(markup).not.toContain("data-blurhash");
  expect(markup).toContain('data-label="likesYou.lockedTile"');
});

test("opens the paywall with the likes_you trigger", () => {
  renderToStaticMarkup(<LockedLikes count={3} previews={[]} name="Rex" />);

  mockHandlers.get("likes-you-unlock")?.();

  expect(push).toHaveBeenCalledWith({
    pathname: SceneName.UpgradeWall,
    params: { trigger: "likes_you" },
  });
});
