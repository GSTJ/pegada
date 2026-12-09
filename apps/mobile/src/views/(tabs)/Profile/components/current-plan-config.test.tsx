import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * The plan row's job is to say what happens to the subscription: renews, ends,
 * or a trial about to turn into a charge. "Until Dec 9th" for both an active
 * renewal and a cancelled sub is what this replaced.
 *
 * Rendered through `react-dom/server` with the RN-flavoured imports stubbed,
 * like the other component tests in this package. Every `onPress` is parked in
 * `mockPresses` by testID so a test can tap a row without a renderer.
 */

type PlanData = {
  userPlan: string;
  willRenew?: boolean;
  periodType?: string;
  expirationDate?: string;
};

const mockPlan: { data: PlanData | undefined; isLoading: boolean } = {
  data: undefined,
  isLoading: false,
};
const mockCustomerInfo: { data: { managementURL: string | null } } = {
  data: { managementURL: "https://manage.example/sub" },
};
const mockLanguage = { value: "en-US" };
const mockPresses = new Map<string, () => void>();
const mockOpenURL = jest.fn((_url: string) => Promise.resolve());
const mockPush = jest.fn();

jest.mock<Record<string, unknown>>("react-native", () => {
  const { createElement } = require("react") as typeof React;

  return {
    Linking: { openURL: (url: string) => mockOpenURL(url) },
    Platform: { OS: "ios" },
    View: ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children),
  };
});

jest.mock<Record<string, unknown>>("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { android: { package: "app.pegada" } } },
}));

jest.mock<Record<string, unknown>>("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { date?: string }) =>
      options?.date ? `${key}|${options.date}` : key,
    i18n: {
      language: mockLanguage.value,
      resolvedLanguage: mockLanguage.value,
    },
  }),
}));

jest.mock<Record<string, unknown>>("react-native-unistyles", () => ({
  StyleSheet: { create: () => ({}) },
  withUnistyles: (component: unknown) => component,
  useUnistyles: () => ({ theme: { colors: { text: "#000" } } }),
}));

jest.mock<Record<string, unknown>>("@/assets/images/Badge.svg", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock<Record<string, unknown>>("@/components/loading", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  useCustomerPlan: () => ({ ...mockPlan, isError: false, refetch: jest.fn() }),
  useCustomerInfo: () => mockCustomerInfo,
}));

jest.mock<Record<string, unknown>>("@/services/payments", () => ({
  UserPlan: { Free: "FREE", Premium: "PREMIUM" },
}));

jest.mock<Record<string, unknown>>("@/types/scene-name", () => ({
  SceneName: { UpgradeWall: "/upgrade-wall" },
}));

jest.mock<Record<string, unknown>>("./Config", () => {
  const { createElement } = require("react") as typeof React;
  const box =
    (tag: string) =>
    ({
      children,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => {
      if (testID && onPress) mockPresses.set(testID, onPress);

      return createElement(tag, { "data-testid": testID }, children);
    };

  return {
    Config: {
      Root: box("section"),
      Container: box("div"),
      Title: box("h3"),
      Description: box("p"),
      IconSlot: box("span"),
      Arrow: () => null,
    },
  };
});

import { CurrentPlanConfig } from "./current-plan-config";

const EXPIRES = "2026-12-09T12:00:00.000Z";

const render = (plan: PlanData) => {
  mockPresses.clear();
  mockPlan.data = plan;

  return renderToStaticMarkup(<CurrentPlanConfig />);
};

beforeEach(() => {
  mockLanguage.value = "en-US";
  mockCustomerInfo.data = { managementURL: "https://manage.example/sub" };
  mockOpenURL.mockClear();
  mockPush.mockClear();
});

describe("the plan row", () => {
  it("says Renews on a subscription that will renew", () => {
    const html = render({
      userPlan: "PREMIUM",
      willRenew: true,
      periodType: "NORMAL",
      expirationDate: EXPIRES,
    });

    expect(html).toContain("profile.plan.renews|Dec 9, 2026");
    expect(html).not.toContain("profile.plan.ends");
  });

  it("says Ends once the subscription is cancelled", () => {
    const html = render({
      userPlan: "PREMIUM",
      willRenew: false,
      periodType: "NORMAL",
      expirationDate: EXPIRES,
    });

    expect(html).toContain("profile.plan.ends|Dec 9, 2026");
    expect(html).not.toContain("profile.plan.renews");
  });

  it("says the trial ends on a trial", () => {
    const html = render({
      userPlan: "PREMIUM",
      willRenew: true,
      periodType: "TRIAL",
      expirationDate: EXPIRES,
    });

    expect(html).toContain("profile.plan.trialEnds|Dec 9, 2026");
  });

  it("writes the date in Portuguese for a pt-BR user", () => {
    mockLanguage.value = "pt-BR";

    const html = render({
      userPlan: "PREMIUM",
      willRenew: true,
      expirationDate: EXPIRES,
    });

    expect(html).toContain("9 dez 2026");
  });

  it("offers the upgrade, with one benefit line, to a free user", () => {
    const html = render({ userPlan: "FREE" });

    expect(html).toContain("profile.plan.upgradeToPremium");
    expect(html).toContain("profile.plan.freeBenefit");
    expect(html).not.toContain("profile-manage-subscription");

    mockPresses.get("profile-current-plan-upgrade")?.();

    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/upgrade-wall",
      params: { trigger: "profile_plan" },
    });
  });
});

describe("manage subscription", () => {
  it("keeps the plan row for premium users from opening the store page", () => {
    render({ userPlan: "PREMIUM", willRenew: true, expirationDate: EXPIRES });

    expect(mockPresses.has("profile-current-plan-premium")).toBe(false);
    expect(mockPresses.has("profile-manage-subscription")).toBe(true);

    mockPresses.get("profile-manage-subscription")?.();

    expect(mockOpenURL).toHaveBeenCalledTimes(1);
  });

  it("is a row for premium users and opens RevenueCat's management URL", () => {
    const html = render({
      userPlan: "PREMIUM",
      willRenew: true,
      expirationDate: EXPIRES,
    });

    expect(html).toContain("profile.plan.manageSubscription");

    mockPresses.get("profile-manage-subscription")?.();

    expect(mockOpenURL).toHaveBeenCalledWith("https://manage.example/sub");
  });

  it("falls back to the store's subscription settings", () => {
    mockCustomerInfo.data = { managementURL: null };

    render({ userPlan: "PREMIUM", willRenew: true, expirationDate: EXPIRES });
    mockPresses.get("profile-manage-subscription")?.();

    expect(mockOpenURL).toHaveBeenCalledWith(
      "https://apps.apple.com/account/subscriptions",
    );
  });
});
