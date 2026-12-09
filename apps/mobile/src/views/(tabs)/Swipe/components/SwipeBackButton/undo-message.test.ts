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
  it("explains a swipe that made a match", () => {
    expect(getUndoFailureMessageKey(overTheWire("match"))).toBe(
      "swipeBack.matched",
    );
  });

  it.each(["expired", "not_latest"])(
    "says the moment has passed for a %s swipe",
    (reason) => {
      expect(getUndoFailureMessageKey(overTheWire(reason))).toBe(
        "swipeBack.unavailable",
      );
    },
  );

  it("recognizes the error when it was thrown locally", () => {
    expect(
      getUndoFailureMessageKey(new SwipeUndoNotAllowedError("match")),
    ).toBe("swipeBack.matched");
  });

  it("asks to try again for anything else", () => {
    expect(getUndoFailureMessageKey(new Error("network"))).toBe(
      "swipeBack.failed",
    );
    expect(
      getUndoFailureMessageKey({
        data: { error: { error_code: "SOMETHING_ELSE" } },
      }),
    ).toBe("swipeBack.failed");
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
  it.each(["expired", "not_latest", "match"])("is true for %s", (reason) => {
    expect(isSwipeStanding(overTheWire(reason))).toBe(true);
  });

  it("is false for a failure worth trying again", () => {
    expect(isSwipeStanding(new Error("network"))).toBe(false);
  });
});
