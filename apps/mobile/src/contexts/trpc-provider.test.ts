/**
 * What a refused session does. The swipe screen sends its first requests
 * together, so a session ended on the server is refused more than once.
 */
import { Alert } from "react-native";

import { logout } from "@/services/logout";

import { trpcQueryClient } from "./trpc-provider";

let mockToken: string | null = null;

jest.mock<Record<string, unknown>>("react-native", () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: "ios" },
}));
jest.mock<Record<string, unknown>>("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.7.4" } },
}));
jest.mock<Record<string, unknown>>("@/i18n", () => ({
  __esModule: true,
  default: { language: "en", t: (key: string) => key },
}));
jest.mock<Record<string, unknown>>("@/services/config", () => ({
  config: { API_URL: "http://api.test" },
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/logout", () => ({
  logout: jest.fn(async () => {
    mockToken = null;
  }),
}));
jest.mock<Record<string, unknown>>("@/services/query-client", () => ({
  queryClient: {},
}));
jest.mock<Record<string, unknown>>("@/services/storage", () => ({
  getData: async () => mockToken,
  StorageKeys: { Token: "token" },
}));

const refusal = () => {
  const error = { json: { code: -32_001, message: "UNAUTHORIZED" } };
  return Response.json([{ error }], { status: 401 });
};

/** A query and a mutation, which never share a request. */
const openTheSwipeScreen = () =>
  Promise.allSettled([
    trpcQueryClient.query("swipe.deck"),
    trpcQueryClient.mutation("user.setLanguage"),
  ]);

const mockFetch = jest.spyOn(globalThis, "fetch");

test("a dead session is one alert and one logout, and so is the next one", async () => {
  mockFetch.mockImplementation(async () => refusal());

  mockToken = "first";
  await openTheSwipeScreen();
  expect(mockFetch).toHaveBeenCalledTimes(2);
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(logout).toHaveBeenCalledTimes(1);

  mockToken = "second";
  await openTheSwipeScreen();
  expect(Alert.alert).toHaveBeenCalledTimes(2);
  expect(logout).toHaveBeenCalledTimes(2);
});

test("a late refusal of an old session leaves the new login alone", async () => {
  mockToken = "old";
  mockFetch.mockImplementation(async () => {
    // Logged out and in again while this one was on its way.
    mockToken = "new";
    return refusal();
  });

  await trpcQueryClient.query("swipe.deck").catch(() => {});

  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(Alert.alert).not.toHaveBeenCalled();
  expect(logout).not.toHaveBeenCalled();
  expect(mockToken).toBe("new");
});
