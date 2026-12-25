import { SwipeUndoNotAllowedError } from "@pegada/shared/errors/errors";

import {
  getUndoFailureMessageKey,
  isPremiumRequired,
  isSwipeStanding,
} from "./undo-message";

/** What the tRPC client throws: the class is gone, the payload is what is left. */
const overTheWire = (reason: string) => ({
  data: {
    error: { error_code: SwipeUndoNotAllowedError.error_code, reason },
  },
});

describe("getUndoFailureMessageKey", () => {
  it("says the moment has passed for an expired swipe", () => {
    expect(getUndoFailureMessageKey(overTheWire("expired"))).toBe(
      "swipeBack.unavailable",
    );
  });
});

describe("isPremiumRequired", () => {
  it("recognizes the Premium-only refusal over the wire", () => {
    expect(
      isPremiumRequired({
        data: { error: { error_code: "PREMIUM_REQUIRED" } },
      }),
    ).toBe(true);
  });

  it("is false for anything else", () => {
    expect(isPremiumRequired(overTheWire("expired"))).toBe(false);
    expect(isPremiumRequired(new Error("network"))).toBe(false);
  });
});

describe("isSwipeStanding", () => {
  it("is true once the server refused the undo", () => {
    expect(isSwipeStanding(overTheWire("match"))).toBe(true);
  });

  it("is false for a failure worth trying again", () => {
    expect(isSwipeStanding(new Error("network"))).toBe(false);
  });
});
