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
let mockVersion = "1.7.4";

jest.mock<Record<string, unknown>>("react-native", () => ({
  AppState: { addEventListener: jest.fn() },
  Platform: { OS: "ios" },
}));
jest.mock<Record<string, unknown>>("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { version: mockVersion };
    },
  },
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
      myDog: { get: { query: mockAsk("myDog") } },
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
    myDog: {
      get: {
        fetch: mockAsk("myDog"),
        getData: mockGetMyDog,
        setData: jest.fn(),
      },
    },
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
/** An answer the server gives on purpose, the way it reaches the client. */
const refusal = (error_code: string) =>
  Object.assign(new Error(error_code), { data: { error: { error_code } } });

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
  if (value instanceof Error) oldest.reject(value);
  else oldest.resolve(value);
  await flush();
};

/** The launch check, whether it asks for the dog after echo or along with it. */
const replyToLaunch = async (echo: unknown, dog: unknown = placedDog) => {
  await reply("echo", echo);
  if (mockPending.get("myDog")?.length) await reply("myDog", dog);
};

const deck = (...ids: string[]) => ({
  items: ids.map((id) => ({ birthDate: new Date(0), id, images: [] })),
  meta: { preferredRadiusKm: 50 },
});

/** A new process over the same disk, wired the way the root layout wires it. */
const launch = async ({ sharedDogId }: { sharedDogId?: string } = {}) => {
  jest.resetModules();
  mockPending.clear();

  const { setPendingDogProfile } =
    require("./linking/handlers/pending-dog-profile") as typeof import("./linking/handlers/pending-dog-profile");
  setPendingDogProfile(sharedDogId);

  const { resolveRoute } =
    require("./launch-route") as typeof import("./launch-route");
  const { trackUser } =
    require("./get-initial-route-name") as typeof import("./get-initial-route-name");
  const { store } = require("@/store") as typeof import("@/store");
  const { Actions } =
    require("@/store/reducers") as typeof import("@/store/reducers");
  const { getActiveCards } =
    require("@/store/selectors") as typeof import("@/store/selectors");
  const { forgetLastSession } =
    require("./last-session") as typeof import("./last-session");

  const { router } = require("expo-router") as typeof import("expo-router");

  const routes: InitialRoute[] = [];

  const land = (routeName: InitialRoute) => {
    if (routes.at(-1) === routeName) return true;
    routes.push(routeName);
    // What the swipe screen does as it mounts.
    if (routeName === "/swipe") {
      trackUser();
      store.dispatch(Actions.dogs.list.refetch());
    }
    return true;
  };
  void resolveRoute(land, { isLaunch: true });
  await flush();

  return {
    cards: () => getActiveCards(store.getState()).map((dog) => dog.id),
    forget: forgetLastSession,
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

const DAY = 24 * 60 * 60 * 1000;

const signIn = (userId: string, expiresIn = 30 * DAY) => {
  const exp = (Date.now() + expiresIn) / 1000;
  const payload = JSON.stringify({ exp, sub: userId });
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
  await replyToLaunch(signedIn);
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
  mockVersion = "1.7.4";
  mockDeckQuery.mockImplementation(mockAsk("deck"));
  mockGetMyDog.mockReturnValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("opens on the cards left over before the server has said anything", async () => {
  const last = await finishASession();
  await last.swipe("a");

  const app = await launch();

  expect(app.routes).toStrictEqual(["/swipe"]);
  expect(app.cards()).toStrictEqual(["b", "c", "d", "e"]);
  expect(app.request().data[0]?.birthDate).toStrictEqual(new Date(0));
});

const travel = (ms: number) => {
  const now = Date.now() + ms;
  jest.spyOn(Date, "now").mockReturnValue(now);
};

test.each<[string, () => void]>([
  ["there is no last session", () => mockDisk.clear()],
  ["another account is signed in", () => signIn("bia")],
  ["nobody is signed in", () => mockSecure.clear()],
  ["the token has run out", () => signIn("ana", -1000)],
  [
    "the app was updated",
    () => {
      mockVersion = "1.8.0";
    },
  ],
  ["the file is damaged", () => mockDisk.set("lastSession", '{"json":{"dogs')],
  ["the cards are three days old", () => travel(3 * DAY)],
  ["the clock went backwards", () => travel(-1000)],
])("asks first, and keeps no cards, when %s", async (_reason, change) => {
  await finishASession();
  change();

  const app = await launch();

  expect(app.routes).toStrictEqual([]);
  expect(mockDeckQuery).toHaveBeenCalledTimes(1);
  expect(mockDisk.size).toBe(0);
});

test("swiping does not make old cards young again", async () => {
  const last = await finishASession();
  travel(3 * DAY - 1000);
  await last.swipe("a");
  travel(1000);

  expect((await launch()).routes).toStrictEqual([]);
});

test("nothing is written after a logout, whatever was on its way", async () => {
  const last = await finishASession();
  await Promise.all([last.swipe("a"), last.forget(), last.swipe("b")]);

  expect(mockDisk.size).toBe(0);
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
    await replyToLaunch(echo, myDog);

    expect(app.routes).toStrictEqual(["/swipe", destination]);
    expect(app.cards()).toStrictEqual([]);
    expect((await launch()).routes).toStrictEqual([]);
  },
);

test("a deleted dog clears the cards and leads to a new profile", async () => {
  await finishASession();

  const app = await launch();
  await reply("deck", refusal("DOG_PROFILE_REQUIRED"));

  expect(app.replace).toHaveBeenCalledWith("/create-profile");
  expect(app.cards()).toStrictEqual([]);
  expect((await launch()).routes).toStrictEqual([]);
});

test("a blocked account gets the error screen, not old cards", async () => {
  await finishASession();

  const app = await launch();
  await reply("deck", refusal("ACCOUNT_BLOCKED"));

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

test("a dog removed since is dropped, not put back on top", async () => {
  await finishASession();

  const app = await launch();
  await reply("deck", deck("c", "d", "e"));
  await app.swipe("a");
  await reply("swipe", refusal("DOG_UNAVAILABLE"));

  expect(app.cards()).toStrictEqual(["b", "c", "d", "e"]);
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

  mockGetMyDog.mockReturnValue(placedDog);
  await replyToLaunch(signedIn);
  expect(mockIdentify).toHaveBeenLastCalledWith(
    expect.objectContaining({ dogs_count: 1 }),
  );
});
