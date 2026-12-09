/**
 * The plan checks that gate paid features (`getIsPremium` in the swipe saga)
 * used to treat "no CustomerInfo yet" as premium. Now only a confirmed premium
 * entitlement counts, and a missing cache entry reads as `unknown`.
 */

import { QueryClient } from "@tanstack/react-query";

const mockQueryClient = new QueryClient();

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

import { PaymentCacheKey } from "@/services/payments";

import { getIsPremium, getPlanStatus } from "./use-payments";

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
