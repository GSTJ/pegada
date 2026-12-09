/**
 * The plan checks that gate paid features (`getIsPremium` in the swipe saga)
 * used to treat "no CustomerInfo yet" as premium. Now only a confirmed premium
 * entitlement counts, and a missing cache entry reads as `unknown`.
 */

import type { FC } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";

const mockQueryClient = new QueryClient();

// A pass-through spy, so the gating test can read the options each `useQuery`
// call was made with. Server rendering never fetches, which makes the options
// the only place `enabled` shows up.
jest.mock<Record<string, unknown>>("@tanstack/react-query", () => {
  const actual = jest.requireActual<typeof import("@tanstack/react-query")>(
    "@tanstack/react-query",
  );

  return { ...actual, useQuery: jest.fn(actual.useQuery) };
});

jest.mock<Record<string, unknown>>("react-native", () => ({
  Alert: { alert: jest.fn() },
  Platform: {
    OS: "ios",
    select: (options: Record<string, unknown>) => options.ios,
  },
}));
jest.mock<Record<string, unknown>>("expo-device", () => ({ isDevice: true }));
jest.mock<Record<string, unknown>>("react-native-purchases", () => ({
  __esModule: true,
  LOG_LEVEL: { VERBOSE: "VERBOSE" },
  default: {
    addCustomerInfoUpdateListener: jest.fn(),
    configure: jest.fn(),
    getCustomerInfo: jest.fn(),
    logIn: jest.fn(),
    logOut: jest.fn(),
    setLogLevel: jest.fn(async () => undefined),
  },
}));
jest.mock<Record<string, unknown>>("@/services/config", () => ({
  config: {
    MAESTRO_E2E: "0",
    REVENUE_CAT_ANDROID_API_KEY: "goog_key",
    REVENUE_CAT_IOS_API_KEY: "appl_key",
  },
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
  getTrcpContext: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/get-logged-user-id", () => ({
  getLoggedUserID: jest.fn(async () => "user-1"),
}));
jest.mock<Record<string, unknown>>("@/services/get-initial-route-name", () => ({
  identifyUser: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/query-client", () => ({
  get queryClient() {
    return mockQueryClient;
  },
}));

import Purchases from "react-native-purchases";

import {
  OfferingsUnavailableError,
  PaymentCacheKey,
  payments,
} from "@/services/payments";

import {
  getIsPremium,
  getPlanStatus,
  shouldRetryOfferings,
  useCustomerInfo,
  useCustomerPlan,
  usePlanStatus,
} from "./use-payments";

const setCustomerInfo = (value: unknown) =>
  mockQueryClient.setQueryData([PaymentCacheKey.CustomerInfo], value);

beforeEach(() => {
  mockQueryClient.clear();
});

describe("getPlanStatus", () => {
  it("is unknown before CustomerInfo has resolved", () => {
    expect(getPlanStatus()).toBe("unknown");
    expect(getIsPremium()).toBe(false);
  });

  it("is free once RevenueCat has answered with nothing", () => {
    setCustomerInfo(null);

    expect(getPlanStatus()).toBe("free");
    expect(getIsPremium()).toBe(false);
  });

  it("is free for CustomerInfo with no active entitlement", () => {
    setCustomerInfo({ entitlements: { active: {}, all: {} } });

    expect(getPlanStatus()).toBe("free");
  });

  it("is premium for an active premium entitlement", () => {
    setCustomerInfo({
      entitlements: {
        active: { premium: { isActive: true } },
        all: { premium: { isActive: true } },
      },
    });

    expect(getPlanStatus()).toBe("premium");
    expect(getIsPremium()).toBe(true);
  });
});

const mockLogIn = jest.mocked(Purchases.logIn);
const mockGetCustomerInfo = jest.mocked(Purchases.getCustomerInfo);
const mockUseQuery = jest.mocked(useQuery);

const loginKey = [PaymentCacheKey.CustomerLogin];
const customerInfoKey = [PaymentCacheKey.CustomerInfo];

const actualUseQuery = jest.requireActual<
  typeof import("@tanstack/react-query")
>("@tanstack/react-query").useQuery;

afterEach(() => {
  mockUseQuery.mockImplementation(actualUseQuery);
});

/**
 * Runs the real `payments.logIn` against a Purchases that rejects it.
 *
 * A failed login query that is mounted again retries (`retryOnMount`), and a
 * server render of it reads as pending while it does. What these tests are
 * about is the login that has already used up its retries, so the retry on
 * mount is switched off for that one query while they run.
 */
const failLogin = async () => {
  mockUseQuery.mockImplementation(((options: { queryKey: unknown[] }) =>
    actualUseQuery(
      options.queryKey[0] === PaymentCacheKey.CustomerLogin
        ? { ...options, retryOnMount: false }
        : options,
    )) as never);
  mockLogIn.mockRejectedValue(new Error("network down"));

  await mockQueryClient
    .fetchQuery({ queryFn: payments.logIn, queryKey: loginKey, retry: false })
    .catch(() => undefined);
};

const renderWithClient = (Probe: FC) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: mockQueryClient },
      createElement(Probe),
    ),
  );

const PlanRow: FC = () => {
  const plan = useCustomerPlan();

  if (plan.isLoading) return createElement("span", null, "loading");

  return createElement("span", null, plan.data?.userPlan ?? "none");
};

describe("useCustomerInfo when the RevenueCat login fails", () => {
  it("does not throw, and a plan row built on it renders free", async () => {
    await failLogin();

    // With the login failed, CustomerInfo is read as the anonymous user's.
    mockGetCustomerInfo.mockResolvedValue({
      entitlements: { active: {}, all: {} },
    } as never);
    await mockQueryClient.fetchQuery({
      queryFn: payments.getCustomerInfo,
      queryKey: customerInfoKey,
    });

    expect(mockQueryClient.getQueryState(loginKey)?.status).toBe("error");
    expect(renderWithClient(PlanRow)).toBe("<span>FREE</span>");
  });

  it("reads a resolved null (nothing came back at all) as free", async () => {
    await failLogin();

    mockGetCustomerInfo.mockRejectedValue(new Error("offline"));
    await mockQueryClient.fetchQuery({
      queryFn: payments.getCustomerInfo,
      queryKey: customerInfoKey,
    });

    expect(renderWithClient(PlanRow)).toBe("<span>FREE</span>");
  });

  it("reports loading, rather than suspending, until the login settles", () => {
    const Probe: FC = () => {
      const info = useCustomerInfo();

      return createElement(
        "span",
        null,
        `${info.isLoading}:${info.data === undefined}`,
      );
    };

    expect(renderWithClient(Probe)).toBe("<span>true:true</span>");
  });
});

describe("usePlanStatus gating on the login settling", () => {
  /** The `enabled` flag the CustomerInfo query was last asked with. */
  const customerInfoEnabled = () => {
    const call = [...mockUseQuery.mock.calls]
      .reverse()
      .map(([options]) => options as { enabled?: boolean; queryKey: unknown[] })
      .find((options) => options.queryKey[0] === PaymentCacheKey.CustomerInfo);

    return call?.enabled;
  };

  const Probe: FC = () => createElement("span", null, usePlanStatus());

  it("holds CustomerInfo back, and reads unknown, while the login is pending", () => {
    expect(renderWithClient(Probe)).toBe("<span>unknown</span>");
    expect(customerInfoEnabled()).toBe(false);
  });

  it("asks for CustomerInfo once the login has succeeded", () => {
    mockQueryClient.setQueryData(loginKey, { customerInfo: {} });

    renderWithClient(Probe);

    expect(customerInfoEnabled()).toBe(true);
  });

  it("asks for CustomerInfo once the login has failed all its retries", async () => {
    await failLogin();

    renderWithClient(Probe);

    expect(customerInfoEnabled()).toBe(true);
  });
});

describe("shouldRetryOfferings", () => {
  it("retries a store error once", () => {
    const error = new OfferingsUnavailableError("error");

    expect(shouldRetryOfferings(0, error)).toBe(true);
    expect(shouldRetryOfferings(1, error)).toBe(false);
  });

  it("never retries a timeout, so the error state shows after about 10s", () => {
    expect(
      shouldRetryOfferings(0, new OfferingsUnavailableError("timeout")),
    ).toBe(false);
  });

  it("retries an unexpected error once", () => {
    expect(shouldRetryOfferings(0, new Error("boom"))).toBe(true);
  });
});
