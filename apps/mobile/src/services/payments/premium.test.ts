import type { CustomerInfo } from "react-native-purchases";

import { hasActivePremium } from "./premium";

const info = (active: Record<string, unknown>) =>
  ({ entitlements: { active, all: active } }) as unknown as CustomerInfo;

test("is true only for an active premium entitlement", () => {
  expect(hasActivePremium(info({ premium: { isActive: true } }))).toBe(true);
  expect(hasActivePremium(info({}))).toBe(false);
  expect(hasActivePremium(info({ other: { isActive: true } }))).toBe(false);
  expect(hasActivePremium(null)).toBe(false);
  expect(hasActivePremium(undefined)).toBe(false);
});
