import type { PurchasesPackage } from "react-native-purchases";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import PlanPackages from "./index";

// Rendered through react-dom/server, so nothing React Native may load. The
// cards, the toggle and the error boundary are replaced by plain host
// elements; what is under test is which plans the list puts on screen.
jest.mock<Record<string, unknown>>("react-native", () => {
  const { createElement } = require("react");

  return {
    ActivityIndicator: () => null,
    View: ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children),
  };
});

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock<Record<string, unknown>>(
  "@/views/UpgradeWall/components/PlanPackages/styles",
  () => ({
    styles: new Proxy({}, { get: () => ({}) }),
  }),
);

jest.mock<Record<string, unknown>>("@/components/text", () => {
  const { createElement } = require("react");

  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      createElement("span", null, children),
  };
});

jest.mock<Record<string, unknown>>("@/components/pressable-area", () => {
  const { createElement } = require("react");

  return {
    PressableArea: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) =>
      createElement(
        "button",
        { type: "button", "data-testid": testID },
        children,
      ),
  };
});

jest.mock<Record<string, unknown>>("./offerings-error-boundary", () => ({
  OfferingsErrorBoundary: ({ children }: { children?: React.ReactNode }) =>
    children,
}));

jest.mock<Record<string, unknown>>("./plan-card", () => {
  const { createElement } = require("react");

  return {
    PlanCard: ({
      planPackage,
      selected,
    }: {
      planPackage: { identifier: string };
      selected: boolean;
    }) =>
      createElement("i", {
        "data-plan": planPackage.identifier,
        "data-selected": String(selected),
      }),
  };
});

// The store lookup behind the trial badge is not what this file is about.
jest.mock<Record<string, unknown>>(
  "@/views/UpgradeWall/use-intro-eligibility",
  () => ({ useIntroEligibilityMap: () => ({}) }),
);

const mockOfferings = { current: undefined as unknown };

jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  useOfferings: () => ({ data: mockOfferings.current }),
}));

const pkg = (packageType: string, identifier: string, price: number) =>
  ({
    identifier,
    packageType,
    product: { identifier: `product_${identifier}`, price },
  }) as unknown as PurchasesPackage;

const annual = pkg("ANNUAL", "$rc_annual", 39.99);
const monthly = pkg("MONTHLY", "$rc_monthly", 7.99);
const weekly = pkg("WEEKLY", "$rc_weekly", 1.99);

const render = (
  availablePackages: PurchasesPackage[],
  selectedPackage: PurchasesPackage | null,
) => {
  mockOfferings.current = {
    annual: availablePackages.find((p) => p.packageType === "ANNUAL"),
    availablePackages,
    monthly: availablePackages.find((p) => p.packageType === "MONTHLY"),
    weekly: availablePackages.find((p) => p.packageType === "WEEKLY"),
  };

  return renderToStaticMarkup(
    <PlanPackages
      selectedPackage={selectedPackage}
      setSelectedPackage={jest.fn()}
    />,
  );
};

const plansIn = (html: string) =>
  [...html.matchAll(/data-plan="([^"]+)"/g)].map((match) => match[1]);

describe("More plans", () => {
  it("collapses the weekly plan behind a toggle when yearly is selected", () => {
    const html = render([weekly, monthly, annual], annual);

    expect(plansIn(html)).toStrictEqual(["$rc_annual", "$rc_monthly"]);
    expect(html).toContain('data-testid="upgrade-wall-more-plans"');
    expect(html).toContain("plans.card.morePlans");
  });

  it("opens the list when a hidden plan is the selected one", () => {
    const html = render([weekly, monthly, annual], weekly);

    expect(plansIn(html)).toStrictEqual([
      "$rc_annual",
      "$rc_monthly",
      "$rc_weekly",
    ]);
    // The toggle is gone: nothing is left to reveal.
    expect(html).not.toContain("upgrade-wall-more-plans");
  });

  it("marks the selected plan, so the CTA never buys something off screen", () => {
    const html = render([weekly, monthly, annual], weekly);

    expect(html).toContain('data-plan="$rc_weekly" data-selected="true"');
    expect(html).toContain('data-plan="$rc_annual" data-selected="false"');
  });

  it("shows no toggle when the offering has nothing to collapse", () => {
    const html = render([monthly, annual], annual);

    expect(plansIn(html)).toStrictEqual(["$rc_annual", "$rc_monthly"]);
    expect(html).not.toContain("upgrade-wall-more-plans");
  });

  it("keeps a weekly-only offering on screen rather than hiding the only plan", () => {
    const html = render([weekly], null);

    expect(plansIn(html)).toStrictEqual(["$rc_weekly"]);
    expect(html).not.toContain("upgrade-wall-more-plans");
  });
});
