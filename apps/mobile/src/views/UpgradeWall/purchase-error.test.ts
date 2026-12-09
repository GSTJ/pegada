import { mapPurchaseError } from "./purchase-error";

const withCode = (code: unknown) => ({ code, message: "boom" });

describe("mapPurchaseError", () => {
  it.each([
    ["1", "cancelled"],
    ["20", "pending"],
    ["6", "already_owned"],
    ["7", "already_owned"],
    ["10", "network"],
    ["35", "network"],
    ["3", "not_allowed"],
    ["2", "store_problem"],
  ])("maps code %s to %s", (code, kind) => {
    expect(mapPurchaseError(withCode(code))).toBe(kind);
  });

  it("reads a numeric code the same as a string one", () => {
    expect(mapPurchaseError(withCode(20))).toBe("pending");
  });

  it("treats the userCancelled flag as a cancel even without a code", () => {
    expect(mapPurchaseError({ userCancelled: true })).toBe("cancelled");
    expect(mapPurchaseError({ code: "2", userCancelled: true })).toBe(
      "cancelled",
    );
  });

  it("falls back to unknown for codes it has no special case for", () => {
    expect(mapPurchaseError(withCode("0"))).toBe("unknown");
    expect(mapPurchaseError(withCode("8"))).toBe("unknown");
    expect(mapPurchaseError(withCode("999"))).toBe("unknown");
  });

  it("falls back to unknown for shapes that are not a RevenueCat error", () => {
    expect(mapPurchaseError(new Error("This product is already active"))).toBe(
      "unknown",
    );
    expect(mapPurchaseError("PAYMENT_PENDING_ERROR")).toBe("unknown");
    expect(mapPurchaseError(null)).toBe("unknown");
    expect(mapPurchaseError(undefined)).toBe("unknown");
    expect(mapPurchaseError({ code: { nested: true } })).toBe("unknown");
    expect(mapPurchaseError({ userCancelled: false })).toBe("unknown");
  });
});
