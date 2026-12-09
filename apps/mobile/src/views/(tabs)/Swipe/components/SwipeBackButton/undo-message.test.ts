import { SwipeUndoNotAllowedError } from "@pegada/shared/errors/errors";

import { getUndoFailureMessageKey } from "./undo-message";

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
