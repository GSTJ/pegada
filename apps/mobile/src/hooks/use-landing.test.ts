/**
 * The server can answer after the app has opened on the last session's cards.
 * By then the person may be typing or paying.
 */
import type { InitialRoute } from "@/services/launch-route";

import type * as React from "react";

import { router } from "expo-router";

import { SceneName } from "@/types/scene-name";

import { useLanding } from "./use-landing";

let mockPathname = "/";
let mockRef: { current: unknown } = { current: undefined };

// One component, one ref, and effects that run as they are declared: enough to
// render the hook again and again without a renderer.
jest.mock<Partial<typeof React>>("react", () => ({
  useEffect: (effect) => void effect(),
  useRef: (() => mockRef) as typeof React.useRef,
}));
jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { canDismiss: jest.fn(), replace: jest.fn() },
  SplashScreen: { hideAsync: jest.fn() },
  usePathname: () => mockPathname,
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));

/** Renders with `pathname` on screen, `isCovering` when it is on top of a tab. */
const render = (
  routeName: InitialRoute,
  { isCovering = false, pathname }: { isCovering?: boolean; pathname: string },
) => {
  mockPathname = pathname;
  jest.mocked(router.canDismiss).mockReturnValue(isCovering);
  useLanding(routeName, true);
};

beforeEach(() => {
  mockRef = { current: undefined };
  render(SceneName.Swipe, { pathname: "/" });
  jest.mocked(router.replace).mockClear();
});

test("a late answer waits for the paywall to close, then moves once", () => {
  render(SceneName.ForceUpdate, {
    isCovering: true,
    pathname: "/upgrade-wall",
  });
  expect(router.replace).not.toHaveBeenCalled();

  render(SceneName.ForceUpdate, { pathname: "/swipe" });
  expect(router.replace).toHaveBeenCalledWith(SceneName.ForceUpdate);

  render(SceneName.ForceUpdate, { pathname: "/somewhere" });
  expect(router.replace).toHaveBeenCalledTimes(1);
});

test("moving around the app never sends the person back to the cards", () => {
  render(SceneName.Swipe, { pathname: "/messages" });

  expect(router.replace).not.toHaveBeenCalled();
});

test("a form the deck request already opened is left alone", () => {
  render(SceneName.CreateProfile, { pathname: "/create-profile" });

  expect(router.replace).not.toHaveBeenCalled();
});
