/**
 * Everything in the app that writes to the matches list, run for real against
 * the link that skips the download. A write must show at once, and the next
 * poll must end on what the server has, never on the list from before it.
 */
import type { MatchList } from "../../jest/match-list-app";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { runSaga } from "redux-saga";

import { showReportSheet } from "@/components/ReportSheet";
import { logout } from "@/services/logout";
import { swipeUserRequest } from "@/store/sagas/dogs/swipe";
import { useFetchNewMessages } from "@/views/Chat/hooks/use-fetch-new-messages";
import { useSendMessage } from "@/views/Chat/hooks/use-send-message";
import DogProfile, { reportUser } from "@/views/DogProfile";
import { answerLike } from "@/views/LikesYou/answer-like";

import { createMatchListApp, match } from "../../jest/match-list-app";

let mockApp: ReturnType<typeof createMatchListApp>;
const mockPress = new Map<string, () => void>();
const mockEffects: (() => void)[] = [];

jest.mock<Record<string, unknown>>("react", () => ({
  ...jest.requireActual<typeof React>("react"),
  // A static render never runs effects, and the chat's poll lives in one.
  useEffect: (effect: () => void) => mockEffects.push(effect),
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: () => mockApp.context,
}));
jest.mock<Record<string, unknown>>("@/services/query-client", () => ({
  get queryClient() {
    return mockApp.queryClient;
  },
}));
jest.mock<Record<string, unknown>>("@/contexts/trpc-provider", () => ({
  api: {
    dog: {
      get: { useSuspenseQuery: () => [{ id: "dog-rex", name: "Rex" }] },
    },
  },
}));
jest.mock<Record<string, unknown>>("expo-router", () => {
  const router = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
  return {
    router,
    useRouter: () => router,
    useLocalSearchParams: () => ({ id: "dog-rex", matchId: "rex" }),
  };
});

// Only the unmatch button of the profile matters here.
jest.mock<Record<string, unknown>>("@/views/DogProfile/styles", () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => children;
  return {
    styles: {},
    Name: Stub,
    Age: Stub,
    Description: Stub,
    ActionLabel: Stub,
    ShareButton: Stub,
    ReportButton: Stub,
    UnmatchButton: ({ onPress }: { onPress: () => void }) => {
      mockPress.set("unmatch", onPress);
      return null;
    },
  };
});
jest.mock<Record<string, unknown>>("react-native", () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => children;
  return { Alert: { alert: jest.fn() }, ScrollView: Stub, View: Stub };
});
jest.mock<Record<string, unknown>>("react-native-unistyles", () => ({
  useUnistyles: () => ({ theme: { colors: {}, spacing: {} } }),
}));
jest.mock<Record<string, unknown>>("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0 }),
}));
jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock<Record<string, unknown>>("react-redux", () => ({
  useDispatch: () => jest.fn(),
  useSelector: jest.fn(),
}));
jest.mock<Record<string, unknown>>("expo-status-bar", () => ({
  StatusBar: () => null,
}));
// Neither is needed here. Both ship ES modules that jest does not compile, and
// a service that logout or the swipe saga runs may import them.
jest.mock<Record<string, unknown>>("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.7.4" } },
}));
jest.mock<Record<string, unknown>>("superjson", () => ({
  __esModule: true,
  default: JSON,
}));
jest.mock<Record<string, unknown>>("@react-navigation/elements", () => ({}));
jest.mock<Record<string, unknown>>("@/components/DogShareOptions", () => ({}));
jest.mock<Record<string, unknown>>("@/components/MainCard", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock<Record<string, unknown>>("@/components/MatchActionBar", () => ({}));
jest.mock<Record<string, unknown>>("@/components/NetworkBoundary", () => ({
  NetworkBoundary: ({ children }: { children?: React.ReactNode }) => children,
}));
jest.mock<Record<string, unknown>>("@/components/ReportSheet", () => ({
  showReportSheet: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/components/LikeLimitReached", () => ({
  showLikeLimitReached: jest.fn(),
}));
jest.mock<Record<string, unknown>>(
  "@/services/use-get-formatted-years",
  () => ({
    useGetFormattedYears: () => () => "",
  }),
);
jest.mock<Record<string, unknown>>("@/views/(tabs)/Swipe", () => ({
  useCustomTopInset: () => 0,
}));
jest.mock<Record<string, unknown>>(
  "@/views/(tabs)/Swipe/components/SwipeHandler",
  () => ({ swipeHandlerRef: {} }),
);
jest.mock<Record<string, unknown>>(
  "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture",
  () => ({ Swipe: { Dislike: "NOT_INTERESTED", Like: "INTERESTED" } }),
);
jest.mock<Record<string, unknown>>(
  "@/views/DogProfile/components/breed-tag",
  () => ({ BreedTag: () => null }),
);
jest.mock<Record<string, unknown>>(
  "@/views/DogProfile/components/GoBack",
  () => ({ __esModule: true, default: () => null }),
);
jest.mock<Record<string, unknown>>("@/views/Chat/components/feedback", () => ({
  FeedbackStatus: { Loading: "Loading", Error: "Error" },
}));

jest.mock<Record<string, unknown>>("@/store", () => ({
  store: { dispatch: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  getIsPremium: () => true,
}));
jest.mock<Record<string, unknown>>("@/services/live-status", () => ({
  endLikeLimitLiveStatus: jest.fn(),
  startLikeLimitLiveStatus: jest.fn(),
}));
jest.mock<Record<string, unknown>>(
  "@/services/payments/prefetch-offerings",
  () => ({ prefetchOfferings: jest.fn() }),
);
jest.mock<Record<string, unknown>>("@/services/payments", () => ({
  payments: { logOut: jest.fn(() => Promise.resolve()) },
}));
jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { track: jest.fn(), reset: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/services/app-review", () => ({
  handleMessageSentAppReview: () => Promise.resolve(),
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  // An error swallowed by a screen is a failed test, not a quiet one.
  sendError: (error: unknown) => {
    throw error;
  },
}));
jest.mock<Record<string, unknown>>("@/services/storage", () => ({
  deleteData: jest.fn(),
  StorageKeys: { Token: "token" },
}));
jest.mock<Record<string, unknown>>(
  "@/services/linking/handlers/initial-notification",
  () => ({ setInitialNotification: jest.fn() }),
);

/** Runs a hook the way a mounted screen would and hands back its value. */
const mount = <Value,>(useHook: () => Value) => {
  let value: Value | undefined;
  const Screen = () => {
    value = useHook();
    return null;
  };
  renderToStaticMarkup(<Screen />);
  for (const effect of mockEffects.splice(0)) effect();
  return value as Value;
};

const texts = (list: MatchList | undefined) =>
  Object.fromEntries(
    (list ?? []).map(({ id, lastMessage }) => [id, lastMessage?.content]),
  );

const swipeLike = { id: "dog-bob", swipeType: "INTERESTED" as never };

/** What a swipe does on the server: a pass ends the match, a like makes one. */
const answerSwipe = (input: unknown) => {
  const { id, swipeType } = input as typeof swipeLike;
  const { server } = mockApp;

  if (swipeType === "NOT_INTERESTED") {
    server.matches = server.matches.filter(({ dog }) => dog.id !== id);
    return {};
  }

  server.matches = [...server.matches, match("bob", "new match")];
  return { match: { id: "bob" } };
};

const newMessage = () => ({
  ...match("rex", "see you at the park").lastMessage,
  id: "message-2",
  matchId: "rex",
});

const receiveMessage = () => {
  mockApp.server.matches = [
    { ...match("rex", ""), lastMessage: newMessage() } as MatchList[number],
    match("luna", "oi"),
  ];
  return newMessage();
};

const writers: [string, () => unknown, Record<string, string>][] = [
  [
    "sending a message",
    () => mount(useSendMessage)("see you at the park"),
    { rex: "see you at the park", luna: "oi" },
  ],
  [
    "a message arriving in an open chat",
    () => {
      // The screen waits for the first page, so an open chat always has one.
      mockApp.queryClient.setQueryData(["messages", "rex"], {
        pages: [[]],
        pageParams: [undefined],
      });

      const setTimer = jest.spyOn(globalThis, "setInterval");
      mount(useFetchNewMessages);
      const [[tick, delay] = []] = setTimer.mock.calls;
      clearInterval(setTimer.mock.results[0]?.value);
      setTimer.mockRestore();
      expect(delay).toBe(5000);
      return tick?.();
    },
    { rex: "see you at the park", luna: "oi" },
  ],
  [
    "unmatching from the profile",
    () => {
      renderToStaticMarkup(<DogProfile />);
      return mockPress.get("unmatch")?.();
    },
    { luna: "oi" },
  ],
  [
    "reporting a dog",
    () => {
      reportUser({ id: "dog-rex", name: "Rex" } as never);
      const [[, onReported] = []] = jest.mocked(showReportSheet).mock.calls;
      return onReported?.();
    },
    { luna: "oi" },
  ],
  [
    "liking back from the Likes tab",
    () => answerLike(swipeLike, swipeLike.swipeType),
    { rex: "hello", luna: "oi", bob: "new match" },
  ],
  [
    "matching from the deck",
    () =>
      runSaga(
        { dispatch: jest.fn(), getState: () => ({ dogs: { config: {} } }) },
        swipeUserRequest,
        { payload: swipeLike } as never,
      ).toPromise(),
    { rex: "hello", luna: "oi", bob: "new match" },
  ],
];

/** The profile's handlers are fire and forget, so give them time to land. */
const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 20);
  });

let closeMessagesTab: () => void;

beforeEach(async () => {
  mockApp = createMatchListApp();
  mockApp.server.procedures = {
    "message.send": receiveMessage,
    "message.allByMatch": () => [receiveMessage()],
    "swipe.swipe": answerSwipe,
  };
  closeMessagesTab = mockApp.messagesTab.subscribe(() => undefined);

  // From here on the app holds a list the server can call unchanged.
  await mockApp.poll();
});

afterEach(() => closeMessagesTab());

describe.each(writers)("%s", (_name, write, expected) => {
  it("shows at once and survives the next polls", async () => {
    await write();
    await settle();
    expect(texts(mockApp.shown())).toStrictEqual(expected);

    await mockApp.poll();
    expect(mockApp.shown()).toStrictEqual(mockApp.server.matches);

    const settled = mockApp.shown();
    await mockApp.poll();
    expect(mockApp.shown()).toBe(settled);
    expect(mockApp.server.answers.at(-1)).toBe("unchanged");
  });

  it("shows the server's list again when the server never kept it", async () => {
    const before = mockApp.server.matches;
    await write();
    await settle();

    mockApp.server.matches = before;
    await mockApp.poll();

    expect(mockApp.shown()).toStrictEqual(before);
  });
});

describe("logging out", () => {
  it("leaves the next account nothing to be told unchanged about", async () => {
    await logout();
    expect(mockApp.shown()).toBeUndefined();

    // Even a list with the same content is downloaded for the new session.
    await mockApp.poll();
    expect(mockApp.server.answers.at(-1)).toBe("list");
  });

  it("shows the next account its own list", async () => {
    await logout();
    mockApp.server.matches = [match("nina", "from another account")];

    await mockApp.poll();

    expect(mockApp.shown()).toStrictEqual(mockApp.server.matches);
  });
});
