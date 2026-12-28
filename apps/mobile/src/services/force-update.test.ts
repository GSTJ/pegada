/**
 * The floor can be raised while the app sits in the background. The wall that
 * goes up then has to survive a restart, also one with no connection, so the
 * cards the next launch would open on have to go with it.
 */
import type * as React from "react";

import { router } from "expo-router";

import { SceneName } from "@/types/scene-name";

import { useForceUpdateOnForeground } from "./force-update";
import { forgetLastSession } from "./last-session";

let mockForceUpdate = false;
const mockListeners: ((status: string) => void)[] = [];

jest.mock<Partial<typeof React>>("react", () => ({
  useEffect: (effect) => void effect(),
}));
jest.mock<Record<string, unknown>>("react-native", () => ({
  AppState: {
    addEventListener: (_event: string, onChange: (status: string) => void) =>
      mockListeners.push(onChange),
  },
}));
jest.mock<Record<string, unknown>>("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.7.4" } },
}));
jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { canDismiss: () => false, replace: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => ({
    client: {
      echo: { get: { query: async () => ({ forceUpdate: mockForceUpdate }) } },
    },
  }),
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));
jest.mock<Record<string, unknown>>("./last-session", () => ({
  forgetLastSession: jest.fn(),
}));

/** Back from the background, far enough apart for the check to run again. */
const comeBack = async (minutes: number) => {
  jest.useFakeTimers({ now: minutes * 60_000 });
  for (const onChange of mockListeners) onChange("active");
  await jest.advanceTimersByTimeAsync(0);
  jest.useRealTimers();
};

test("a floor raised in the background takes the saved cards with it", async () => {
  useForceUpdateOnForeground();

  await comeBack(10);
  expect(forgetLastSession).not.toHaveBeenCalled();

  mockForceUpdate = true;
  await comeBack(20);
  expect(router.replace).toHaveBeenCalledWith(SceneName.ForceUpdate);
  expect(forgetLastSession).toHaveBeenCalledTimes(1);
});
