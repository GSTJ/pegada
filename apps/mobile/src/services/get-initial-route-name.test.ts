/**
 * The defect: the launch query got one attempt, and every failure of it -
 * including the cold start timeout the app already retries everywhere else -
 * landed the user on sign in. A user with a valid token in storage was sent to
 * a screen they were already past, and the login there answers "Already logged
 * in", so there was no way out but reinstalling.
 *
 * A token on disk outlives a failed request. It is the only evidence of a
 * session this function has when nothing answers, so it decides the fallback.
 *
 * Every React Native flavoured import is stubbed, matching the other tests in
 * this package: there is no RN transform here.
 */
import { Alert } from "react-native";

import { createTRPCClientProxy } from "@trpc/client";
import { createTRPCQueryUtils } from "@trpc/react-query";
import { initTRPC, TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import superjson from "superjson";

import { getTrcpContext } from "@/contexts/trcp-context";
import { trpcQueryClient } from "@/contexts/trpc-provider";
import { sendError } from "@/services/error-tracking";
import { rememberMinimumSupportedVersion } from "@/services/force-update";
import { rememberFreeDailyLikeLimit } from "@/services/free-daily-like-limit";
import { logout } from "@/services/logout";
import { queryClient } from "@/services/query-client";
import { getData } from "@/services/storage";
import { TRANSIENT_RETRY_ATTEMPTS } from "@/services/transient-retry";
import { SceneName } from "@/types/scene-name";

import {
  getInitialRouteName,
  LAUNCH_ROUTE_BUDGET_MS,
} from "./get-initial-route-name";

// Ships ES modules only, which this Jest setup does not transform. Same envelope
// as the real one for plain JSON, because the 401 handler reads through it.
jest.mock<Record<string, unknown>>("superjson", () => ({
  __esModule: true,
  default: {
    deserialize: ({ json }: { json: unknown }) => json,
    serialize: (json: unknown) => ({ json }),
  },
}));

jest.mock<Record<string, unknown>>("react-native", () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: "ios" },
}));

jest.mock<Record<string, unknown>>("@/i18n", () => ({
  __esModule: true,
  default: { language: "en", t: (key: string) => key },
}));

jest.mock<Record<string, unknown>>("@/services/config", () => ({
  config: { API_URL: "https://api.test" },
}));

jest.mock<Record<string, unknown>>("@/services/logout", () => ({
  logout: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/services/query-client", () => {
  const { QueryClient } = jest.requireActual<
    typeof import("@tanstack/react-query")
  >("@tanstack/react-query");

  return { queryClient: new QueryClient() };
});

jest.mock<Record<string, unknown>>("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.7.2" } },
}));

jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { identify: jest.fn() },
}));

jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/services/force-update", () => ({
  rememberMinimumSupportedVersion: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/services/free-daily-like-limit", () => ({
  rememberFreeDailyLikeLimit: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/services/get-logged-user-id", () => ({
  getLoggedUserID: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/services/storage", () => ({
  getData: jest.fn(),
  StorageKeys: { Token: "token" },
}));

const echoQuery = jest.fn();
const dogQuery = jest.fn();
const myDogFetch = jest.fn();

const mockGetData = jest.mocked(getData);

/** The failure this function is built around: an attempt that never answered. */
const timedOut = () => Promise.reject(new TypeError("Aborted"));

/** A server that accepted the connection and then went quiet. */
const neverAnswers = () =>
  new Promise(() => {
    // Accepted, and then nothing.
  });

/** The same, but honouring the abort the launch attaches to each attempt. */
const hangsUntilAbandoned = (
  _input: unknown,
  options: { signal: AbortSignal },
) =>
  new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => {
      reject(new TypeError("Aborted"));
    });
  });

const dogWithLocation = {
  images: [],
  user: { latitude: -23.5, longitude: -46.6 },
};

beforeEach(() => {
  jest.mocked(getTrcpContext).mockReturnValue({
    client: {
      echo: { get: { query: echoQuery } },
      myDog: { get: { query: dogQuery } },
    },
    myDog: { get: { fetch: myDogFetch, setData: jest.fn() } },
  } as unknown as ReturnType<typeof getTrcpContext>);

  echoQuery.mockReset();
  dogQuery.mockReset();
  dogQuery.mockResolvedValue(dogWithLocation);
  myDogFetch.mockReset();
  myDogFetch.mockResolvedValue(dogWithLocation);
  mockGetData.mockResolvedValue(null);
});

afterEach(() => {
  jest.useRealTimers();
});

test("opens the app when the launch query never answers and a token is stored", async () => {
  echoQuery.mockImplementation(timedOut);
  mockGetData.mockResolvedValue("stored-token");

  await expect(getInitialRouteName()).resolves.toBe(SceneName.Swipe);
});

test("still sends a device with no token to sign in", async () => {
  echoQuery.mockImplementation(timedOut);

  await expect(getInitialRouteName()).resolves.toBe(SceneName.SignIn);
});

test("retries the launch query instead of giving up on the first timeout", async () => {
  echoQuery.mockImplementation(timedOut);
  mockGetData.mockResolvedValue("stored-token");

  await getInitialRouteName();

  expect(echoQuery).toHaveBeenCalledTimes(TRANSIENT_RETRY_ATTEMPTS + 1);
});

test("routes normally when a retry recovers the launch query", async () => {
  echoQuery
    .mockImplementationOnce(timedOut)
    .mockResolvedValue({ authenticated: true, forceUpdate: false });
  mockGetData.mockResolvedValue("stored-token");

  await expect(getInitialRouteName()).resolves.toBe(SceneName.Swipe);
});

test("sends the user to sign in when the server answers that the token is not valid", async () => {
  echoQuery.mockResolvedValue({ authenticated: false, forceUpdate: false });
  mockGetData.mockResolvedValue("stored-token");

  // An answer, not a failure: the server looked at the token and refused it.
  await expect(getInitialRouteName()).resolves.toBe(SceneName.SignIn);
  expect(echoQuery).toHaveBeenCalledTimes(1);
});

test("keeps a token holder out of sign in when the dog query is the one that fails", async () => {
  echoQuery.mockResolvedValue({ authenticated: true, forceUpdate: false });
  dogQuery.mockImplementation(timedOut);
  myDogFetch.mockImplementation(timedOut);
  mockGetData.mockResolvedValue("stored-token");

  await expect(getInitialRouteName()).resolves.toBe(SceneName.Swipe);
});

test("gives up on the splash screen once the launch budget is spent", async () => {
  jest.useFakeTimers();
  echoQuery.mockImplementation(neverAnswers);
  mockGetData.mockResolvedValue("stored-token");

  const routeName = getInitialRouteName();
  await jest.advanceTimersByTimeAsync(LAUNCH_ROUTE_BUDGET_MS);

  // A server that accepts the connection and then says nothing cannot hold the
  // splash screen open. The stored token answers from disk instead.
  await expect(routeName).resolves.toBe(SceneName.Swipe);
});

test("abandons a hanging attempt in time to make another inside the budget", async () => {
  jest.useFakeTimers();
  echoQuery.mockImplementation(hangsUntilAbandoned);
  mockGetData.mockResolvedValue("stored-token");

  const routeName = getInitialRouteName();
  await jest.advanceTimersByTimeAsync(LAUNCH_ROUTE_BUDGET_MS);

  await expect(routeName).resolves.toBe(SceneName.Swipe);
  // Two attempts, not one that ran out the clock and not a third the budget
  // could not pay for.
  expect(echoQuery).toHaveBeenCalledTimes(2);
});

test("keeps the launch budget inside a wait someone will sit through", () => {
  // `useProtectedRoute` runs the launch again when the route segments change,
  // so the worst case a user feels is twice this.
  expect(LAUNCH_ROUTE_BUDGET_MS).toBeLessThanOrEqual(10_000);
});

/**
 * The launch through the app's own tRPC client and a real tRPC handler, with
 * only `fetch` replaced. What a batch does to status codes, abort signals and
 * the 401 handler is decided in there, and a mocked `query` cannot see it.
 */
describe("over HTTP", () => {
  const answerEcho = jest.fn();
  const answerDog = jest.fn();

  const t = initTRPC.create({ transformer: superjson });
  const router = t.router({
    echo: t.router({ get: t.procedure.query(() => answerEcho()) }),
    myDog: t.router({ get: t.procedure.query(() => answerDog()) }),
  });

  const fetchSpy = jest.spyOn(globalThis, "fetch");
  const utils = createTRPCQueryUtils({ client: trpcQueryClient, queryClient });

  /** The procedures each HTTP request asked for, in order. */
  const requests = () =>
    fetchSpy.mock.calls.map(([url]) =>
      new URL(String(url)).pathname.replace("/trpc/", ""),
    );

  const signedIn = {
    authenticated: true,
    forceUpdate: false,
    freeDailyLikeLimit: 20,
    minimumSupportedVersion: "1.0.0",
  };

  const unauthorized = () => {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  };

  const serverError = () => {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
  };

  beforeEach(() => {
    // The same two halves `api.useUtils()` puts together.
    jest.mocked(getTrcpContext).mockReturnValue({
      client: createTRPCClientProxy(trpcQueryClient),
      myDog: utils.myDog,
    } as never);
    mockGetData.mockResolvedValue("stored-token");
    answerEcho.mockReset().mockReturnValue(signedIn);
    answerDog.mockReset().mockReturnValue(dogWithLocation);
    fetchSpy.mockImplementation((url, init) =>
      fetchRequestHandler({
        endpoint: "/trpc",
        req: new Request(String(url), init),
        router,
      }),
    );
  });

  afterEach(() => {
    queryClient.clear();
  });

  afterAll(() => {
    fetchSpy.mockRestore();
  });

  it("routes a signed in launch on one request and leaves the dog in the cache", async () => {
    await expect(getInitialRouteName()).resolves.toBe(SceneName.Swipe);

    expect(requests()).toStrictEqual(["echo.get,myDog.get"]);
    expect(utils.myDog.get.getData()).toMatchObject(dogWithLocation);
  });

  it("takes a missing dog profile as an answer, not as a failed query", async () => {
    answerDog.mockReturnValue(null);

    await expect(getInitialRouteName()).resolves.toBe(SceneName.CreateProfile);
    expect(requests()).toStrictEqual(["echo.get,myDog.get"]);
  });

  it("sends echo alone when there is no token", async () => {
    mockGetData.mockResolvedValue(null);
    answerEcho.mockReturnValue({ ...signedIn, authenticated: false });

    await expect(getInitialRouteName()).resolves.toBe(SceneName.SignIn);
    expect(requests()).toStrictEqual(["echo.get"]);
  });

  it("lands a rejected token on sign in without a session expired alert", async () => {
    answerEcho.mockReturnValue({ ...signedIn, authenticated: false });
    answerDog.mockImplementation(unauthorized);

    await expect(getInitialRouteName()).resolves.toBe(SceneName.SignIn);

    expect(requests()).toStrictEqual(["echo.get,myDog.get"]);
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
    expect(sendError).not.toHaveBeenCalled();
  });

  it("ends the session once when echo knows the account but the dog query refuses it", async () => {
    // A deleted account: echo still finds the row, protected calls answer 401.
    answerDog.mockImplementation(unauthorized);
    jest.mocked(logout).mockImplementationOnce(async () => {
      mockGetData.mockResolvedValue(null);
    });

    await expect(getInitialRouteName()).resolves.toBe(SceneName.SignIn);

    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("keeps what echo answered when the dog query fails", async () => {
    answerEcho.mockReturnValue({
      ...signedIn,
      forceUpdate: true,
      minimumSupportedVersion: "9.0.0",
    });
    answerDog.mockImplementation(serverError);

    await expect(getInitialRouteName()).resolves.toBe(SceneName.ForceUpdate);

    expect(requests()).toStrictEqual(["echo.get,myDog.get"]);
    expect(rememberMinimumSupportedVersion).toHaveBeenCalledWith("9.0.0");
    expect(rememberFreeDailyLikeLimit).toHaveBeenCalledWith(20);
  });

  it("asks for the dog again when it is the only one that failed", async () => {
    // No profile on the second ask: the offline fallback would say Swipe.
    answerDog.mockImplementationOnce(serverError).mockReturnValue(null);

    await expect(getInitialRouteName()).resolves.toBe(SceneName.CreateProfile);
    expect(requests()).toStrictEqual(["echo.get,myDog.get", "myDog.get"]);
  });

  it("abandons a hanging batch at the launch timeout and retries echo alone", async () => {
    jest.useFakeTimers();
    fetchSpy.mockImplementation((_url, init) =>
      hangsUntilAbandoned(undefined, init as { signal: AbortSignal }).then(
        () => new Response(),
      ),
    );

    const routeName = getInitialRouteName();
    await jest.advanceTimersByTimeAsync(LAUNCH_ROUTE_BUDGET_MS);

    await expect(routeName).resolves.toBe(SceneName.Swipe);
    expect(requests()).toStrictEqual(["echo.get,myDog.get", "echo.get"]);
  });
});
