/**
 * The rules for what may be shown before the server has been asked. The store,
 * the deck saga and the launch are covered in launch-route.test.ts; this is only
 * about when the file on disk counts and when it must be gone.
 */
import type { SwipeDog } from "@/store/reducers/dogs/swipe";

const mockDisk = new Map<string, string>();
let mockToken: string | null = null;
let mockVersion = "1.7.4";

jest.mock<Record<string, unknown>>("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { version: mockVersion };
    },
  },
}));
jest.mock<Record<string, unknown>>("expo-secure-store", () => ({
  getItemAsync: async () => mockToken,
}));
jest.mock<Record<string, unknown>>(
  "@react-native-async-storage/async-storage",
  () => ({
    getItem: async (key: string) => mockDisk.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockDisk.set(key, value);
    },
    removeItem: async (key: string) => {
      mockDisk.delete(key);
    },
  }),
);
jest.mock<Record<string, unknown>>(
  "@react-native-anywhere/polyfill-base64",
  () => ({}),
);
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));

import {
  confirmLastSession,
  forgetLastSession,
  LAST_SESSION_MAX_AGE_MS,
  readLastDeck,
  saveLastDeck,
} from "./last-session";

const DAY_IN_SECONDS = 24 * 60 * 60;

const tokenFor = (userId: string, expiresIn = 30 * DAY_IN_SECONDS) => {
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  return ["{}", JSON.stringify({ exp, sub: userId }), ""]
    .map((part) => Buffer.from(part).toString("base64url"))
    .join(".");
};

const dogs = ["a", "b"].map((id) => ({
  birthDate: new Date("2020-01-02"),
  id,
  images: [],
})) as unknown as SwipeDog[];

const save = () => saveLastDeck({ dogs }, { isFresh: true });

beforeEach(async () => {
  await forgetLastSession();
  mockToken = tokenFor("ana");
  mockVersion = "1.7.4";
  await confirmLastSession();
  await save();
});

afterEach(() => {
  jest.useRealTimers();
});

test("gives the same user the same cards back, dates included", async () => {
  await expect(readLastDeck()).resolves.toStrictEqual({
    dogs,
    meta: undefined,
  });
});

test.each<[string, () => void]>([
  [
    "another account is signed in",
    () => {
      mockToken = tokenFor("bia");
    },
  ],
  [
    "nobody is signed in",
    () => {
      mockToken = null;
    },
  ],
  [
    "the token has run out",
    () => {
      mockToken = tokenFor("ana", -1);
    },
  ],
  [
    "the app was updated",
    () => {
      mockVersion = "1.8.0";
    },
  ],
  [
    "the file is damaged",
    () => {
      mockDisk.set("lastSession", '{"json":{"dogs":[{');
    },
  ],
  [
    "the deck is too old",
    () => {
      jest.useFakeTimers({ now: Date.now() + LAST_SESSION_MAX_AGE_MS });
    },
  ],
  [
    "the clock went backwards",
    () => {
      jest.useFakeTimers({ now: Date.now() - 60_000 });
    },
  ],
])("is not used, and is removed, when %s", async (_reason, change) => {
  change();

  await expect(readLastDeck()).resolves.toBeNull();
  expect(mockDisk.size).toBe(0);
});

test("swiping does not make an old deck young again", async () => {
  jest.useFakeTimers({ now: Date.now() + LAST_SESSION_MAX_AGE_MS - 1000 });
  await saveLastDeck({ dogs }, { isFresh: false });
  jest.setSystemTime(Date.now() + 1000);

  await expect(readLastDeck()).resolves.toBeNull();
});

test("nothing is written after a logout, not even by a write already asked for", async () => {
  const late = save();
  const loggedOut = forgetLastSession();
  const later = save();
  await Promise.all([late, loggedOut, later]);

  expect(mockDisk.size).toBe(0);
});

test("an empty deck leaves no file", async () => {
  await saveLastDeck({ dogs: [] }, { isFresh: false });

  expect(mockDisk.size).toBe(0);
});
