/**
 * The swipe screen sends its first requests together. When the session behind
 * them is dead, every one of them comes back refused, and each used to put its
 * own alert on screen and log out again.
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
jest.mock<Record<string, unknown>>("@/services/logout", () => ({
  logout: jest.fn(async () => {}),
}));
jest.mock<Record<string, unknown>>("@/services/query-client", () => ({
  queryClient: {},
}));
jest.mock<Record<string, unknown>>("@/services/storage", () => ({
  getData: async () => mockToken,
  StorageKeys: { Token: "token" },
}));

const refuse = async () =>
  Response.json(
    [{ error: { json: { code: -32001, message: "UNAUTHORIZED" } } }],
    {
      status: 401,
    },
  );

const askAs = async (token: string | null) => {
  mockToken = token;
  await trpcQueryClient.query("myDog.get").catch(() => {});
};

beforeEach(() => {
  jest.spyOn(globalThis, "fetch").mockImplementation(refuse);
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("one dead session is one message and one logout", async () => {
  await askAs("first");
  await askAs("first");

  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(logout).toHaveBeenCalledTimes(1);

  await askAs("second");

  expect(Alert.alert).toHaveBeenCalledTimes(2);
});
