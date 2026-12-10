import type { PurchasesPackage } from "react-native-purchases";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { initI18n } from "@pegada/shared/i18n/i18n";
import { changeLanguage, use } from "i18next";
import { initReactI18next } from "react-i18next";

import { PlanCard } from "./plan-card";

// Rendered through react-dom/server, so nothing React Native may load. Every
// native piece the card draws is replaced by a plain host element; the copy is
// real, read from the shipped en and pt-BR catalogues.
jest.mock<Record<string, unknown>>("react-native", () => {
  const { createElement } = require("react");

  // Drops `testID` and `style`, which a DOM element would warn about.
  return {
    View: ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children),
  };
});

jest.mock<Record<string, unknown>>("./styles", () => {
  const { createElement } = require("react");

  const host = (element: string) =>
    function Stub({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) {
      return createElement(element, { "data-testid": testID }, children);
    };

  return {
    PercentText: host("span"),
    PlanContainer: host("div"),
    Price: host("span"),
    styles: new Proxy(
      { useVariants: () => undefined },
      { get: (target, key) => (key in target ? Reflect.get(target, key) : {}) },
    ),
  };
});

jest.mock<Record<string, unknown>>("@/components/text", () => {
  const { createElement } = require("react");

  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      createElement("span", null, children),
  };
});

jest.mock<Record<string, unknown>>(
  "@/views/UpgradeWall/components/Checkbox",
  () => ({ Checkbox: () => null }),
);

beforeAll(async () => {
  await initI18n(use(initReactI18next));
});

const annual = {
  identifier: "$rc_annual",
  packageType: "ANNUAL",
  product: {
    identifier: "premium_yearly",
    introPrice: null,
    price: 39.99,
    pricePerMonthString: "$3.33",
    pricePerWeekString: "$0.77",
    priceString: "$39.99",
    subscriptionPeriod: "P1Y",
    title: "Pegada Premium",
  },
};

const monthly = {
  identifier: "$rc_monthly",
  packageType: "MONTHLY",
  product: {
    identifier: "premium_monthly",
    introPrice: null,
    price: 7.99,
    pricePerMonthString: "$7.99",
    pricePerWeekString: "$1.85",
    priceString: "$7.99",
    subscriptionPeriod: "P1M",
    title: "Pegada Premium",
  },
};

const weekly = {
  identifier: "$rc_weekly",
  packageType: "WEEKLY",
  product: {
    identifier: "premium_weekly",
    introPrice: null,
    price: 1.99,
    pricePerMonthString: "$8.62",
    pricePerWeekString: "$1.99",
    priceString: "$1.99",
    subscriptionPeriod: "P1W",
    title: "Pegada Premium",
  },
};

const withTrial = (
  pkg: typeof annual,
  introPrice: Record<string, unknown>,
) => ({
  ...pkg,
  product: { ...pkg.product, introPrice },
});

const render = (pkg: unknown, savingPercent?: number, eligible = true) =>
  renderToStaticMarkup(
    <PlanCard
      eligible={eligible}
      selected={false}
      onPress={jest.fn()}
      planPackage={pkg as PurchasesPackage}
      savingPercent={savingPercent}
    />,
  );

/** Text of the card with the markup stripped, spaces collapsed. */
const textOf = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

describe("in English", () => {
  beforeAll(async () => {
    await changeLanguage("en-US");
  });

  it("leads annual with the billed amount, the per-week breakdown after it, and one ribbon with the saving", () => {
    const text = textOf(render(annual, 61));

    expect(text).toContain("Yearly");
    expect(text).toContain("$39.99/yr");
    expect(text).toContain("$0.77/wk");
    // The billed amount comes first, the breakdown follows it.
    expect(text.indexOf("$39.99/yr")).toBeLessThan(text.indexOf("$0.77/wk"));
    expect(text).not.toContain("billed");
    expect(text).toContain("Save 61%");
    // One ribbon only: the saving says more than "Best value" when it exists.
    expect(text).not.toContain("Best value");
  });

  it("falls back to the best value ribbon on annual when there is no saving to state", () => {
    expect(textOf(render(annual))).toContain("Best value");
  });

  it("quotes monthly as the monthly charge, with no ribbon and no conversion", () => {
    const text = textOf(render(monthly));

    expect(text).toContain("$7.99/mo");
    expect(text).not.toContain("billed");
    expect(text).not.toContain("Best value");
    expect(text).not.toContain("$1.85");
  });

  it("quotes weekly as the weekly charge, not a per-month number", () => {
    const text = textOf(render(weekly));

    expect(text).toContain("Weekly");
    expect(text).toContain("$1.99/wk");
    expect(text).not.toContain("$8.62");
    expect(text).not.toContain("/mo");
  });

  it("shows the trial badge for a zero-priced intro offer only", () => {
    const freeWeek = {
      cycles: 1,
      periodNumberOfUnits: 1,
      periodUnit: "WEEK",
      price: 0,
    };

    const free = textOf(render(withTrial(annual, freeWeek)));
    const discounted = textOf(
      render(withTrial(annual, { ...freeWeek, price: 0.99 })),
    );
    const none = textOf(render(annual));

    expect(free).toContain("7 days free");
    // The offer exists, but the store says this user already used it.
    const alreadyUsed = textOf(
      render(withTrial(annual, freeWeek), undefined, false),
    );

    expect(alreadyUsed).not.toContain("free");
    expect(discounted).not.toContain("free");
    expect(none).not.toContain("free");
  });

  it("renders a package with an empty billing period without throwing", () => {
    const odd = {
      ...weekly,
      packageType: "CUSTOM",
      product: { ...weekly.product, subscriptionPeriod: "" },
    };

    expect(textOf(render(odd))).toContain("$1.99");
    expect(textOf(render(odd))).not.toContain("/");
  });
});

describe("in Brazilian Portuguese", () => {
  beforeAll(async () => {
    await changeLanguage("pt-BR");
  });

  it("reads annual as the billed amount with a per-week breakdown, and the trial in days", () => {
    const brAnnual = withTrial(
      {
        ...annual,
        product: {
          ...annual.product,
          pricePerWeekString: "R$ 2,31",
          priceString: "R$ 119,90",
        },
      },
      { cycles: 1, periodNumberOfUnits: 1, periodUnit: "WEEK", price: 0 },
    );
    const text = textOf(render(brAnnual, 49));

    expect(text).toContain("R$ 119,90/ano");
    expect(text).toContain("R$ 2,31/sem");
    expect(text).not.toContain("cobrado");
    expect(text).not.toContain("Melhor custo-benefício");
    expect(text).toContain("Economize 49%");
    expect(text).toContain("7 dias grátis");
  });

  it("reads weekly as /sem and monthly as /mês", () => {
    expect(textOf(render(weekly))).toContain("$1.99/sem");
    expect(textOf(render(monthly))).toContain("$7.99/mês");
  });

  it("says one day, not one days", () => {
    const freeDay = withTrial(annual, {
      cycles: 1,
      periodNumberOfUnits: 1,
      periodUnit: "DAY",
      price: 0,
    });
    const text = textOf(render(freeDay));

    expect(text).toContain("1 dia grátis");
  });
});
