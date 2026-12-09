const mockHandle = jest.fn();
const mockSendError = jest.fn();

jest.mock("../errors/errors", () => ({
  sendError: (...args: unknown[]) => mockSendError(...args),
}));

jest.mock("../services/payment-service", () => ({
  __esModule: true,
  default: class {
    handleRevenueCatEvent = (...args: unknown[]) => mockHandle(...args);
  },
}));

import { processRevenueCatWebhook } from "./revenuecat-webhook";

beforeEach(() => {
  mockHandle.mockReset();
  mockSendError.mockReset();
});

describe("processRevenueCatWebhook", () => {
  const body = { api_version: "1.0", event: { id: "evt_1", type: "RENEWAL" } };

  it("answers 200 for a handled event and hands it over untouched", async () => {
    mockHandle.mockResolvedValue(undefined);

    await expect(processRevenueCatWebhook(body)).resolves.toBe(200);
    expect(mockHandle).toHaveBeenCalledWith(body);
  });

  it.each([
    ["an empty object", {}],
    ["null", null],
    ["a string", "event"],
    ["an array", []],
    ["an event that is not an object", { event: "RENEWAL" }],
    ["a null event", { event: null }],
    ["an event with no type", { event: { id: "evt_1" } }],
    ["an event whose type is not a string", { event: { type: 7 } }],
  ])("answers 400 and handles nothing for %s", async (_label, malformed) => {
    await expect(processRevenueCatWebhook(malformed)).resolves.toBe(400);
    expect(mockHandle).not.toHaveBeenCalled();
  });

  it("answers 500 and reports the error so RevenueCat retries", async () => {
    const failure = new Error("database unavailable");
    mockHandle.mockRejectedValue(failure);

    await expect(processRevenueCatWebhook(body)).resolves.toBe(500);
    expect(mockSendError).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({
        revenueCatEventId: "evt_1",
        revenueCatEventType: "RENEWAL",
      }),
    );
  });
});
