/**
 * The server can answer after the app has opened on the last session's cards.
 * By then the person may be typing or paying.
 */
import type { InitialRoute } from "@/services/launch-route";

import type * as React from "react";

import { router, SplashScreen } from "expo-router";

import { SceneName } from "@/types/scene-name";

import { useLanding } from "./use-landing";

let mockPathname = "/";
let mockRefs: { current: unknown }[] = [];
let mockRefIndex = 0;
let mockCleanup: ReturnType<React.EffectCallback>;
let mockDeps: React.DependencyList | undefined;

// One component whose refs live between renders, and an effect that is cleaned
// up and run again when its deps change: enough to render without a renderer.
jest.mock<Partial<typeof React>>("react", () => ({
  useEffect: (effect, deps) => {
    if (deps?.every((dep, index) => dep === mockDeps?.[index])) return;
    mockDeps = deps;
    mockCleanup?.();
    mockCleanup = effect();
  },
  useRef: ((initial: unknown) => {
    mockRefs[mockRefIndex] ??= { current: initial };
    return mockRefs[mockRefIndex++];
  }) as typeof React.useRef,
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
  mockRefIndex = 0;
  jest.mocked(router.canDismiss).mockReturnValue(isCovering);
  useLanding(routeName, true);
};

/** A new process, with nothing left over from the one before. */
const start = () => {
  jest.useFakeTimers();
  mockRefs = [];
  mockDeps = undefined;
  mockCleanup = undefined;
};

beforeEach(() => {
  start();
  render(SceneName.Swipe, { pathname: "/" });
  jest.mocked(router.replace).mockClear();
});

test("the splash stays up until the next screen has rendered", () => {
  expect(SplashScreen.hideAsync).not.toHaveBeenCalled();

  // Not "/swipe": a tapped notification can be on top by the first render.
  render(SceneName.Swipe, { pathname: "/chat/1" });
  expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);

  render(SceneName.Swipe, { pathname: "/messages" });
  jest.advanceTimersByTime(1000);
  expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
});

test("the splash lifts after a second when the path never changes", () => {
  jest.advanceTimersByTime(600);
  // The server's answer lands meanwhile. It must not start the wait over.
  render(SceneName.SignIn, { pathname: "/" });
  jest.advanceTimersByTime(399);
  expect(SplashScreen.hideAsync).not.toHaveBeenCalled();

  jest.advanceTimersByTime(1);
  expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);

  jest.advanceTimersByTime(1000);
  expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
});

test("the splash lifts when the move itself throws", () => {
  start();
  jest.mocked(router.replace).mockImplementationOnce(() => {
    throw new Error("Not mounted");
  });

  expect(() => render(SceneName.SignIn, { pathname: "/" })).toThrow(
    "Not mounted",
  );
  jest.advanceTimersByTime(1000);

  expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
});

test("the splash lifts at once when the link already opened the right screen", () => {
  start();
  render(SceneName.Swipe, { pathname: "/swipe" });

  expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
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
