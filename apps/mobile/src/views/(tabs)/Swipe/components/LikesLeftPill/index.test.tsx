import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { initI18n } from "@pegada/shared/i18n/i18n";
import { Language } from "@pegada/shared/i18n/types/types";
import { createInstance } from "i18next";

import { LikesLeftPill } from "./index";

/**
 * The pill is the warning before the wall. What is pinned: when it appears,
 * when it gets loud, that premium never sees it, and that a tap lands on the
 * paywall with the like-limit trigger. Copy is read from the shipped
 * resources in both languages, plural forms included.
 */

let mockRemaining: number | null | undefined;
let mockIsPremium = false;
const mockHandlers = new Map<string, () => void>();
const mockPush = jest.fn();
// oxlint-disable-next-line no-unassigned-vars -- set in beforeAll, read by the hoisted react-i18next factory.
let mockT: (key: string, options?: Record<string, unknown>) => string;

jest.mock<Record<string, unknown>>("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: mockT }),
}));

jest.mock<Record<string, unknown>>("react-redux", () => ({
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({ dogs: { config: { remainingLikes: mockRemaining } } }),
}));

jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  usePlanStatus: () => (mockIsPremium ? "premium" : "free"),
}));

jest.mock<Record<string, unknown>>("@/components/text", () => {
  const { createElement } = require("react") as typeof React;

  return {
    Text: ({
      children,
      color,
    }: {
      children?: React.ReactNode;
      color?: string;
    }) => createElement("span", { "data-color": color }, children),
  };
});

jest.mock<Record<string, unknown>>("@/types/scene-name", () => ({
  SceneName: { UpgradeWall: "/upgrade-wall" },
}));

jest.mock<Record<string, unknown>>("./styles", () => {
  const { createElement } = require("react") as typeof React;

  return {
    styles: { wrapper: "wrapper", pill: "pill", pillUrgent: "urgent" },
    PillPressable: ({
      children,
      onPress,
      style,
      testID,
    }: {
      children?: React.ReactNode;
      onPress: () => void;
      style: (string | false)[];
      testID: string;
    }) => {
      mockHandlers.set(testID, onPress);
      return createElement(
        "button",
        { type: "button", className: style.filter(Boolean).join(" ") },
        children,
      );
    },
  };
});

const i18n = createInstance();

beforeAll(async () => {
  await initI18n(i18n);
  // The typed `t` only takes keys it can see, and the mock hands it any string.
  const translate = i18n.t as unknown as (
    key: string,
    options?: Record<string, unknown>,
  ) => string;
  mockT = (key, options) => translate(key, options);
});

beforeEach(async () => {
  await i18n.changeLanguage(Language.EnUs);
  mockRemaining = undefined;
  mockIsPremium = false;
  mockHandlers.clear();
  mockPush.mockClear();
});

const render = () => renderToStaticMarkup(<LikesLeftPill />);

describe("when it shows", () => {
  it.each([5, 4])("is calm at %i likes left", (remaining) => {
    mockRemaining = remaining;
    const html = render();

    expect(html).toContain(`${remaining} likes left`);
    expect(html).not.toContain("urgent");
    expect(html).toContain('data-color="text"');
  });

  it.each([3, 2])("gets emphasized at %i likes left", (remaining) => {
    mockRemaining = remaining;
    const html = render();

    expect(html).toContain(`${remaining} likes left`);
    expect(html).toContain("urgent");
    expect(html).toContain('data-color="white"');
  });

  it("reads right in the singular and at none", () => {
    mockRemaining = 1;
    expect(render()).toContain("1 like left");

    mockRemaining = 0;
    expect(render()).toContain("No likes left");
  });

  it.each([6, 25, undefined, null])("is absent at %s", (remaining) => {
    mockRemaining = remaining;

    expect(render()).toBe("");
  });

  it("is absent for premium", () => {
    mockRemaining = 2;
    mockIsPremium = true;

    expect(render()).toBe("");
  });
});

test("reads in Brazilian Portuguese, with the right plural", async () => {
  await i18n.changeLanguage(Language.PtBr);

  mockRemaining = 4;
  expect(render()).toContain("4 curtidas restantes");

  mockRemaining = 1;
  expect(render()).toContain("1 curtida restante");

  // Portuguese counts zero as singular, which would say "0 curtida restante".
  mockRemaining = 0;
  expect(render()).toContain("Sem curtidas restantes");
});

test("a tap goes straight to the paywall with the like-limit trigger", () => {
  mockRemaining = 3;
  render();

  mockHandlers.get("likes-left-pill")?.();

  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/upgrade-wall",
    params: { trigger: "like_limit" },
  });
});
