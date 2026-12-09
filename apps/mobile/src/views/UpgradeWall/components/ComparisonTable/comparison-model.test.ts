import { FREE_DAILY_SWIPE_LIMIT } from "@pegada/shared/constants/constants";

import { getComparisonRows, PREMIUM_BENEFITS } from "./comparison-model";

describe("getComparisonRows", () => {
  it("compares the free like limit against unlimited", () => {
    const likes = getComparisonRows("other").find((row) => row.id === "likes");

    expect(likes?.free).toStrictEqual({
      kind: "limit",
      value: FREE_DAILY_SWIPE_LIMIT,
    });
    expect(likes?.premium).toStrictEqual({ kind: "unlimited" });
  });

  it("includes seeing who liked your dog, which free does not get", () => {
    const row = getComparisonRows("other").find((r) => r.id === "likes_you");

    expect(row?.free).toStrictEqual({ kind: "none" });
    expect(row?.premium).toStrictEqual({ kind: "included" });
  });

  it.each([
    ["like_limit", "likes"],
    ["swipe_back", "undo"],
    ["likes_you", "likes_you"],
    ["new_match", "seen_first"],
    ["remove_ads", "no_ads"],
  ])("highlights the row for %s", (trigger, id) => {
    const highlighted = getComparisonRows(trigger)
      .filter((row) => row.highlighted)
      .map((row) => row.id);

    expect(highlighted).toStrictEqual([id]);
  });

  it("highlights nothing for a trigger with no row of its own", () => {
    expect(
      getComparisonRows("profile_plan").some((row) => row.highlighted),
    ).toBe(false);
  });

  it("keeps one row per benefit", () => {
    const ids = PREMIUM_BENEFITS.map((row) => row.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});
