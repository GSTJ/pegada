/**
 * A cold start for someone who was on the deck last time, with the real store,
 * reducers, sagas, storage and route decision. Only the server and the native
 * modules are stand-ins, and every server answer is held until the test lets it
 * go, so "before the network" means before any answer at all.
 */
import type { InitialRoute } from "./launch-route";

const mockDisk = new Map<string, string>();
const mockSecure = new Map<string, string>();

type Reply = {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
};
const mockPending = new Map<string, Reply[]>();
const mockAsk = (path: string) => () =>
  new Promise((resolve, reject) => {
    mockPending.set(path, [
      ...(mockPending.get(path) ?? []),
      { reject, resolve },
    ]);
  });
const mockDeckQuery = jest.fn();
const mockGetMyDog = jest.fn();
const mockIdentify = jest.fn();

jest.mock<Record<string, unknown>>("react-native", () => ({
  AppState: { addEventListener: jest.fn() },
  Platform: { OS: "ios" },
}));
jest.mock<Record<string, unknown>>("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.7.4" } },
}));
jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn() },
}));
jest.mock<Record<string, unknown>>("expo-secure-store", () => ({
  getItemAsync: async (key: string) => mockSecure.get(key) ?? null,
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
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => ({
    client: {
      echo: { get: { query: mockAsk("echo") } },
      swipe: {
        deck: { query: mockDeckQuery },
        swipe: { mutate: mockAsk("swipe") },
      },
    },
    dog: { get: { setData: jest.fn() } },
    likes: {
      count: { invalidate: jest.fn() },
      received: { invalidate: jest.fn() },
    },
    match: { getAll: { invalidate: jest.fn() } },
    myDog: { get: { fetch: mockAsk("myDog"), getData: mockGetMyDog } },
  }),
}));
jest.mock<Record<string, unknown>>("@/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));
jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: {
    identify: (_userId: string, props: unknown) => mockIdentify(props),
  },
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  getIsPremium: () => false,
}));
jest.mock<Record<string, unknown>>("@/components/LikeLimitReached", () => ({
  showLikeLimitReached: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/live-status", () => ({
  endLikeLimitLiveStatus: jest.fn(),
  startLikeLimitLiveStatus: jest.fn(),
}));
jest.mock<Record<string, unknown>>(
  "@/services/payments/prefetch-offerings",
  () => ({ prefetchOfferings: jest.fn() }),
);
jest.mock<Record<string, unknown>>(
  "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture",
  () => ({
    Swipe: { Dislike: "NOT_INTERESTED", Like: "INTERESTED" },
  }),
);

const signedIn = { authenticated: true, forceUpdate: false };
const placedDog = { id: "me", images: [], user: { latitude: 1, longitude: 1 } };
const missingProfile = {
  data: { error: { error_code: "DOG_PROFILE_REQUIRED" } },
};

const flush = async (turns = 5): Promise<void> => {
  jest.advanceTimersByTime(0);
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  if (turns > 1) await flush(turns - 1);
};

const reply = async (path: string, value: unknown) => {
  const [oldest, ...rest] = mockPending.get(path) ?? [];
  if (!oldest) throw new Error(`Nothing asked for ${path}`);
  mockPending.set(path, rest);
  if (value instanceof Error || value === missingProfile) oldest.reject(value);
  else oldest.resolve(value);
  await flush();
};

const deck = (...ids: string[]) => ({
  items: ids.map((id) => ({ id, images: [] })),
  meta: { preferredRadiusKm: 50 },
});

/** A new process over the same disk, wired the way the root layout wires it. */
const launch = async ({ sharedDogId }: { sharedDogId?: string } = {}) => {
  jest.resetModules();
  mockPending.clear();

  const { setPendingDogProfile } =
    require("./linking/handlers/pending-dog-profile") as typeof import("./linking/handlers/pending-dog-profile");
  setPendingDogProfile(sharedDogId);

  const { resolveLaunchRoute } =
    require("./launch-route") as typeof import("./launch-route");
  const { trackUser } =
    require("./get-initial-route-name") as typeof import("./get-initial-route-name");
  const { store } = require("@/store") as typeof import("@/store");
  const { Actions } =
    require("@/store/reducers") as typeof import("@/store/reducers");
  const { getActiveCards } =
    require("@/store/selectors") as typeof import("@/store/selectors");

  const { router } = require("expo-router") as typeof import("expo-router");

  const routes: InitialRoute[] = [];

  void resolveLaunchRoute((routeName) => {
    if (routes.at(-1) === routeName) return true;
    routes.push(routeName);
    // What the swipe screen does as it mounts.
    if (routeName === "/swipe") {
      trackUser();
      store.dispatch(Actions.dogs.list.refetch());
    }
    return true;
  });
  await flush();

  return {
    cards: () => getActiveCards(store.getState()).map((dog) => dog.id),
    replace: router.replace,
    request: () => store.getState().dogs.request,
    routes,
    swipe: async (id: string) => {
      store.dispatch(
        Actions.dogs.swipe.request({
          id,
          swipeType: "NOT_INTERESTED" as Parameters<
            typeof Actions.dogs.swipe.request
          >[0]["swipeType"],
        }),
      );
      await flush();
    },
  };
};

const signIn = (userId: string) => {
  const payload = JSON.stringify({
    exp: Date.now() / 1000 + 3600,
    sub: userId,
  });
  mockSecure.set(
    "token",
    ["{}", payload, ""]
      .map((part) => Buffer.from(part).toString("base64url"))
      .join("."),
  );
};

/** The session before this one: confirmed, on the deck, five cards loaded. */
const finishASession = async () => {
  const app = await launch();
  await reply("echo", signedIn);
  await reply("myDog", placedDog);
  await reply("deck", deck("a", "b", "c", "d", "e"));
  return app;
};

// Every launch loads the modules again. The first one also compiles them, which
// is not what a test's own time limit is for.
beforeAll(() => {
  require("./launch-route");
}, 60_000);

beforeEach(() => {
  // Answers are held back for good in most of these, and the launch budget's
  // timer would hold the process open with them.
  jest.useFakeTimers({
    doNotFake: ["Date", "nextTick", "queueMicrotask", "setImmediate"],
  });
  mockDisk.clear();
  mockSecure.clear();
  signIn("ana");
  mockDeckQuery.mockImplementation(mockAsk("deck"));
  mockGetMyDog.mockReturnValue(undefined);
});

test("opens on the cards left over before the server has said anything", async () => {
  const last = await finishASession();
  await last.swipe("a");

  const app = await launch();

  expect(app.routes).toStrictEqual(["/swipe"]);
  expect(app.cards()).toStrictEqual(["b", "c", "d", "e"]);
});

test("asks first when there is no last session", async () => {
  const app = await launch();

  expect(app.routes).toStrictEqual([]);
  expect(mockDeckQuery).not.toHaveBeenCalled();
});

test("asks first for a shared dog link, which landing would use up", async () => {
  await finishASession();

  const app = await launch({ sharedDogId: "shared-dog" });

  expect(app.routes).toStrictEqual([]);
});

test.each<[string, Record<string, unknown>[], string]>([
  [
    "an update is required",
    [{ ...signedIn, forceUpdate: true }],
    "/force-update",
  ],
  [
    "the session is refused",
    [{ ...signedIn, authenticated: false }],
    "/sign-in",
  ],
  [
    "the location is gone",
    [signedIn, { ...placedDog, user: {} }],
    "/ask-for-location",
  ],
])(
  "sends the person on when %s, and the next launch asks first",
  async (_reason, [echo, myDog], destination) => {
    await finishASession();

    const app = await launch();
    await reply("echo", echo);
    if (myDog) await reply("myDog", myDog);

    expect(app.routes).toStrictEqual(["/swipe", destination]);
    expect(app.cards()).toStrictEqual([]);
    expect((await launch()).routes).toStrictEqual([]);
  },
);

test("a deleted dog clears the cards and leads to a new profile", async () => {
  await finishASession();

  const app = await launch();
  await reply("deck", missingProfile);

  expect(app.replace).toHaveBeenCalledWith("/create-profile");
  expect(app.cards()).toStrictEqual([]);
  expect((await launch()).routes).toStrictEqual([]);
});

test("a blocked account gets the error screen, not old cards", async () => {
  await finishASession();

  const app = await launch();
  await reply(
    "deck",
    Object.assign(new Error("blocked"), {
      data: { error: { error_code: "ACCOUNT_BLOCKED" } },
    }),
  );

  expect(app.cards()).toStrictEqual([]);
  expect(app.request().error).toBeDefined();
  expect((await launch()).routes).toStrictEqual([]);
});

test("a dropped connection leaves the cards up", async () => {
  await finishASession();

  const app = await launch();
  await reply("deck", new TypeError("Network request failed"));

  expect(app.cards()).toStrictEqual(["a", "b", "c", "d", "e"]);
});

test("the new deck keeps the two cards on screen and replaces the rest", async () => {
  await finishASession();

  const app = await launch();
  await app.swipe("a");
  // Asked before the swipe, so it still lists "a". "d" is gone, "b" moved.
  await reply("deck", deck("x", "a", "c", "b", "e", "y"));

  expect(mockDeckQuery).toHaveBeenLastCalledWith({ limit: 15, notIn: [] });
  expect(app.cards()).toStrictEqual(["b", "c", "x", "e", "y"]);
});

test("a dog swiped before the kill stays out, even when the swipe failed", async () => {
  const last = await finishASession();
  await last.swipe("a");
  await reply("swipe", new TypeError("Network request failed"));
  // Back on top for this session, as always, and the deck is written again.
  expect(last.cards()[0]).toBe("a");
  await last.swipe("b");

  expect((await launch()).cards()).toStrictEqual(["c", "d", "e"]);
});

test("says nothing about the dog until it is known", async () => {
  await finishASession();
  mockIdentify.mockClear();

  await launch();
  expect(mockIdentify).toHaveBeenCalledTimes(1);
  expect(mockIdentify.mock.calls[0]?.[0]).not.toHaveProperty("dogs_count");

  await reply("echo", signedIn);
  mockGetMyDog.mockReturnValue(placedDog);
  await reply("myDog", placedDog);
  expect(mockIdentify).toHaveBeenLastCalledWith(
    expect.objectContaining({ dogs_count: 1 }),
  );
});
