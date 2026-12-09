/**
 * `getOfferings` used to swallow every failure and return null, so a device
 * with no current offering (or a store outage) showed an empty plan list above
 * a CTA that spun forever. It now throws a typed error the paywall can show.
 *
 * `isStubRevenueCatKey` and `isIosSimulator` are read once at import, so each
 * scenario loads a fresh copy of the module with its own mocks.
 */

const mockSendError = jest.fn();
const mockGetOfferings = jest.fn();

type Scenario = {
  apiKey: string;
  isDevice: boolean;
  os?: string;
};

const load = ({ apiKey, isDevice, os = "ios" }: Scenario) => {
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
        getOfferings: mockGetOfferings,
        logOut: jest.fn(),
        setLogLevel: jest.fn(async () => undefined),
      },
    }));
    jest.doMock<Record<string, unknown>>("@/services/config", () => ({
      config: {
        MAESTRO_E2E: "0",
        REVENUE_CAT_ANDROID_API_KEY: apiKey,
        REVENUE_CAT_IOS_API_KEY: apiKey,
      },
    }));
    jest.doMock<Record<string, unknown>>("@/services/error-tracking", () => ({
      sendError: mockSendError,
    }));
    jest.doMock<Record<string, unknown>>("@/contexts/trcp-context", () => ({
      getTrcpContext: jest.fn(),
    }));
    jest.doMock<Record<string, unknown>>("@/services/get-logged-user-id", () => ({
      getLoggedUserID: jest.fn(async () => "user-1"),
    }));
    jest.doMock<Record<string, unknown>>("@/services/query-client", () => ({
      queryClient: { setQueryData: jest.fn() },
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

    const error = await payments.getOfferings().catch((error: unknown) => error);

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

    const error = await payments.getOfferings().catch((error: unknown) => error);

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

    expect(offering.availablePackages.map((it) => it.packageType)).toStrictEqual([
      "MONTHLY",
      "ANNUAL",
      "WEEKLY",
    ]);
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
