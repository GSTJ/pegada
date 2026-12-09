import type { CustomerInfo } from "react-native-purchases";

import { describeRestoreResult } from "./restore-result";

const info = (active: Record<string, unknown>) =>
  ({ entitlements: { active, all: active } }) as unknown as CustomerInfo;

describe("describeRestoreResult", () => {
  it("is restored when premium is active", () => {
    expect(describeRestoreResult(info({ premium: { isActive: true } }))).toBe(
      "restored",
    );
  });

  it("is empty when nothing is active", () => {
    expect(describeRestoreResult(info({}))).toBe("empty");
  });

  it("is empty for a lapsed premium, which is not in the active map", () => {
    const lapsed = {
      entitlements: {
        active: {},
        all: { premium: { isActive: false } },
      },
    } as unknown as CustomerInfo;

    expect(describeRestoreResult(lapsed)).toBe("empty");
  });

  it("is empty when RevenueCat had no answer", () => {
    expect(describeRestoreResult(null)).toBe("empty");
    expect(describeRestoreResult(undefined)).toBe("empty");
  });
});
