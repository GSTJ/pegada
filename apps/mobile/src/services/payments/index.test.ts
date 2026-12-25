/**
 * `getOfferings` used to swallow every failure and return null, so a device
 * with no current offering (or a store outage) showed an empty plan list above
 * a CTA that spun forever. It now throws a typed error the paywall can show.
 *
 * `isStubRevenueCatKey` and `isIosSimulator` are read once at import, so each
 * scenario loads a fresh copy of the module with its own mocks.
 */
import { QueryClient } from "@tanstack/react-query";

const mockSendError = jest.fn();
const mockGetOfferings = jest.fn();
const mockGetCustomerInfo = jest.fn();
const mockLogIn = jest.fn();
const mockSetEmail = jest.fn();
const mockDogFetch = jest.fn();
const mockGetQueryData = jest.fn();

type Scenario = {
  apiKey: string;
  isDevice: boolean;
  maestro?: boolean;
  os?: string;
};

const load = ({ apiKey, isDevice, maestro = false, os = "ios" }: Scenario) => {
  let loaded: typeof import("./index") | undefined;

  jest.isolateModules(() => {
    jest.doMock<Record<string, unknown>>("react-native", () => ({
      Alert: { alert: jest.fn() },
      Platform: {
        OS: os,
        select: (options: Record<string, unknown>) =>
          options[os] ?? options.default,
      },
    }));
    jest.doMock<Record<string, unknown>>("expo-device", () => ({ isDevice }));
    jest.doMock<Record<string, unknown>>("react-native-purchases", () => ({
      __esModule: true,
      LOG_LEVEL: { VERBOSE: "VERBOSE" },
      default: {
        addCustomerInfoUpdateListener: jest.fn(),
        configure: jest.fn(),
        getCustomerInfo: mockGetCustomerInfo,
        getOfferings: mockGetOfferings,
        logIn: mockLogIn,
        logOut: jest.fn(),
        setDisplayName: jest.fn(),
        setEmail: mockSetEmail,
        setLogLevel: jest.fn(async () => undefined),
      },
    }));
    jest.doMock<Record<string, unknown>>("@/services/config", () => ({
      config: {
        MAESTRO_E2E: maestro ? "1" : "0",
        REVENUE_CAT_ANDROID_API_KEY: apiKey,
        REVENUE_CAT_IOS_API_KEY: apiKey,
      },
    }));
    jest.doMock<Record<string, unknown>>("@/services/error-tracking", () => ({
      sendError: mockSendError,
    }));
    jest.doMock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
      getTrcpContext: () => ({
        client: { payment: { maestroGrantPremium: { mutate: jest.fn() } } },
        myDog: { get: { fetch: mockDogFetch } },
      }),
    }));
    jest.doMock<Record<string, unknown>>(
      "@/services/get-logged-user-id",
      () => ({
        getLoggedUserID: jest.fn(async () => "user-1"),
      }),
    );
    jest.doMock<Record<string, unknown>>("@/services/query-client", () => ({
      queryClient: {
        getQueryData: mockGetQueryData,
        setQueryData: jest.fn(),
      },
    }));

    loaded = require("./index") as typeof import("./index");
  });

  if (!loaded) throw new Error("payments module did not load");

  return loaded;
};

const REAL_KEY = "appl_realkey";

beforeEach(() => {
  jest.useRealTimers();
  mockGetOfferings.mockReset();
  mockGetCustomerInfo.mockReset();
  mockLogIn.mockReset();
  mockGetQueryData.mockReset();
});

describe("getOfferings on a real device", () => {
  it("returns the current offering", async () => {
    const current = { identifier: "default", availablePackages: [] };
    mockGetOfferings.mockResolvedValue({ current });
    const { payments } = load({ apiKey: REAL_KEY, isDevice: true });

    await expect(payments.getOfferings()).resolves.toBe(current);
    expect(mockSendError).not.toHaveBeenCalled();
  });

  it("throws reason `empty` when there is no current offering", async () => {
    mockGetOfferings.mockResolvedValue({ current: null });
    const { OfferingsUnavailableError, payments } = load({
      apiKey: REAL_KEY,
      isDevice: true,
    });

    const error = await payments
      .getOfferings()
      .catch((error: unknown) => error);

    expect(error).toBeInstanceOf(OfferingsUnavailableError);
    expect(error).toMatchObject({ reason: "empty" });
    expect(mockSendError).toHaveBeenCalledWith(error);
  });

  it("wraps a store failure as reason `error`, keeping the cause", async () => {
    const cause = new Error("network down");
    mockGetOfferings.mockRejectedValue(cause);
    const { OfferingsUnavailableError, payments } = load({
      apiKey: REAL_KEY,
      isDevice: true,
    });

    const error = await payments
      .getOfferings()
      .catch((error: unknown) => error);

    expect(error).toBeInstanceOf(OfferingsUnavailableError);
    expect(error).toMatchObject({ cause, reason: "error" });
    expect(mockSendError).toHaveBeenCalledWith(error);
  });

  it("throws reason `timeout` when the store never answers", async () => {
    jest.useFakeTimers();
    mockGetOfferings.mockReturnValue(
      new Promise(() => {
        // never settles
      }),
    );
    const { OFFERINGS_TIMEOUT_MS, payments } = load({
      apiKey: REAL_KEY,
      isDevice: true,
    });

    const result = payments.getOfferings().catch((error: unknown) => error);
    jest.advanceTimersByTime(OFFERINGS_TIMEOUT_MS);

    await expect(result).resolves.toMatchObject({ reason: "timeout" });
  });
});

describe("synthetic fallbacks", () => {
  it("still returns the synthetic offering for a stub key", async () => {
    const { payments } = load({ apiKey: "ci-stub", isDevice: true });

    const offering = await payments.getOfferings();

    expect(
      offering.availablePackages.map((it) => it.packageType),
    ).toStrictEqual(["MONTHLY", "ANNUAL", "WEEKLY"]);
    expect(mockGetOfferings).not.toHaveBeenCalled();
  });

  it("still returns the synthetic offering on the iOS simulator with no current offering", async () => {
    mockGetOfferings.mockResolvedValue({ current: null });
    const { payments } = load({ apiKey: REAL_KEY, isDevice: false });

    const offering = await payments.getOfferings();

    expect(offering.identifier).toBe("default");
    expect(offering.availablePackages).toHaveLength(3);
  });
});

const customerInfo = (active: Record<string, unknown>) =>
  ({ entitlements: { active, all: active } }) as never;

describe("getPlanStatusFromCustomerInfo", () => {
  const { payments } = load({ apiKey: REAL_KEY, isDevice: true });

  it("is unknown while nothing has resolved", () => {
    expect(payments.getPlanStatusFromCustomerInfo(undefined)).toBe("unknown");
  });

  it("is free for a resolved null (RevenueCat failed or unconfigured)", () => {
    expect(payments.getPlanStatusFromCustomerInfo(null)).toBe("free");
  });

  it("is free for CustomerInfo with no active entitlement", () => {
    expect(payments.getPlanStatusFromCustomerInfo(customerInfo({}))).toBe(
      "free",
    );
  });

  it("is free when only an unrelated entitlement is active", () => {
    expect(
      payments.getPlanStatusFromCustomerInfo(
        customerInfo({ other: { isActive: true } }),
      ),
    ).toBe("free");
  });

  it("is premium for an active premium entitlement", () => {
    expect(
      payments.getPlanStatusFromCustomerInfo(
        customerInfo({ premium: { isActive: true } }),
      ),
    ).toBe("premium");
  });

  it("is free when the premium entitlement has already expired", () => {
    const expirationDate = new Date(Date.now() - 60_000).toISOString();

    expect(
      payments.getPlanStatusFromCustomerInfo(
        customerInfo({
          premium: {
            expirationDate,
            isActive: true,
          },
        }),
      ),
    ).toBe("free");
  });

  it("is premium while the entitlement expires in the future", () => {
    const expirationDate = new Date(Date.now() + 86_400_000).toISOString();

    expect(
      payments.getPlanStatusFromCustomerInfo(
        customerInfo({
          premium: {
            expirationDate,
            isActive: true,
          },
        }),
      ),
    ).toBe("premium");
  });

  it("keeps a premium entitlement whose expiration date cannot be read", () => {
    expect(
      payments.getPlanStatusFromCustomerInfo(
        customerInfo({
          premium: { expirationDate: "not a date", isActive: true },
        }),
      ),
    ).toBe("premium");
  });

  it("reads the Maestro synthetic purchase as premium", async () => {
    const stub = load({ apiKey: "ci-stub", isDevice: true, maestro: true });

    // The stub key alone is not a purchase: nothing granted, nothing premium.
    await expect(stub.payments.getCustomerInfo()).resolves.toBeNull();

    const purchased = await stub.payments.purchasePackage({
      product: { identifier: "premium_yearly" },
    } as never);

    expect(
      stub.payments.getPlanStatusFromCustomerInfo(purchased?.customerInfo),
    ).toBe("premium");
    // ...and it sticks, so a focus refetch does not drop back to free.
    expect(
      stub.payments.getPlanStatusFromCustomerInfo(
        await stub.payments.getCustomerInfo(),
      ),
    ).toBe("premium");
  });
});

describe("getCustomerInfo", () => {
  it("keeps the cached CustomerInfo when a refetch fails", async () => {
    const cached = customerInfo({ premium: { isActive: true } });
    mockGetCustomerInfo.mockRejectedValue(new Error("offline"));
    mockGetQueryData.mockReturnValue(cached);
    const { payments } = load({ apiKey: REAL_KEY, isDevice: true });

    await expect(payments.getCustomerInfo()).resolves.toBe(cached);
    expect(mockSendError).toHaveBeenCalledTimes(1);
  });

  it("resolves null when it fails with nothing cached", async () => {
    mockGetCustomerInfo.mockRejectedValue(new Error("offline"));
    mockGetQueryData.mockReturnValue(undefined);
    const { payments } = load({ apiKey: REAL_KEY, isDevice: true });

    await expect(payments.getCustomerInfo()).resolves.toBeNull();
  });
});

describe("logIn", () => {
  it("rethrows a RevenueCat failure so it is retried, not cached", async () => {
    const failure = new Error("login failed");
    mockLogIn.mockRejectedValue(failure);
    const { payments } = load({ apiKey: REAL_KEY, isDevice: true });

    await expect(payments.logIn()).rejects.toBe(failure);
    expect(mockSendError).toHaveBeenCalledWith(failure);
  });

  it("reads the email off the dog the launch just cached, without a request", async () => {
    const dogCache = new QueryClient();
    const requestDog = jest.fn(async () => ({
      name: "Rex",
      user: { email: "fetched@test.dev" },
    }));
    const ask = (options?: object) =>
      dogCache.fetchQuery({
        ...options,
        queryFn: requestDog,
        queryKey: ["myDog"],
      });
    mockLogIn.mockResolvedValue({ customerInfo: {} });
    mockDogFetch.mockImplementation((_input, options) => ask(options));
    const { payments } = load({ apiKey: REAL_KEY, isDevice: true });

    dogCache.setQueryData(["myDog"], {
      name: "Rex",
      user: { email: "cached@test.dev" },
    });
    await payments.logIn();
    await new Promise(setImmediate);

    expect(requestDog).not.toHaveBeenCalled();
    expect(mockSetEmail).toHaveBeenCalledWith("cached@test.dev");

    // Nothing usable in the cache: it still has to ask.
    dogCache.clear();
    await payments.logIn();
    await new Promise(setImmediate);

    expect(requestDog).toHaveBeenCalledTimes(1);
    expect(mockSetEmail).toHaveBeenLastCalledWith("fetched@test.dev");
    dogCache.clear();
  });
});

describe("getIntroEligibility on Android", () => {
  const pkg = (defaultOption: unknown) =>
    ({
      product: { defaultOption, identifier: "premium_yearly" },
    }) as unknown as Parameters<
      ReturnType<typeof load>["payments"]["getIntroEligibility"]
    >[0];

  it("is eligible when Play attached a free phase to the default option", async () => {
    const { payments } = load({
      apiKey: "goog_realkey",
      isDevice: true,
      os: "android",
    });

    await expect(
      payments.getIntroEligibility(pkg({ freePhase: { billingPeriod: {} } })),
    ).resolves.toBe(true);
  });

  it("is not eligible without a free phase", async () => {
    const { payments } = load({
      apiKey: "goog_realkey",
      isDevice: true,
      os: "android",
    });

    await expect(
      payments.getIntroEligibility(pkg({ freePhase: null })),
    ).resolves.toBe(false);
    await expect(payments.getIntroEligibility(pkg(null))).resolves.toBe(false);
  });
});
