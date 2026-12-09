import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { initI18n } from "@pegada/shared/i18n/i18n";
import { changeLanguage, use } from "i18next";
import { initReactI18next } from "react-i18next";

import { LegalFooter } from "./index";

// Rendered through react-dom/server, so nothing React Native may load. The
// copy is real, read from the shipped en and pt-BR catalogues.
jest.mock<Record<string, unknown>>("react-native", () => {
  const { createElement } = require("react");

  return {
    Platform: { OS: "ios" },
    View: ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children),
  };
});
jest.mock<Record<string, unknown>>("react-native-unistyles", () => ({
  StyleSheet: {
    create: (
      styles: Record<string, unknown> | ((theme: unknown) => unknown),
    ) =>
      typeof styles === "function"
        ? styles({ spacing: new Proxy({}, { get: () => 0 }) })
        : styles,
  },
  useUnistyles: () => ({ theme: { dark: false, spacing: {} } }),
}));
jest.mock<Record<string, unknown>>("@/components/text", () => {
  const { createElement } = require("react");

  return {
    Text: ({
      children,
      testID,
    }: {
      children?: React.ReactNode;
      testID?: string;
    }) => createElement("span", { "data-testid": testID }, children),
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
    }) => createElement("a", { "data-testid": testID }, children),
  };
});
jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { track: jest.fn() },
}));
jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));
jest.mock<Record<string, unknown>>("@/services/open-web-browser", () => ({
  openWebBrowser: jest.fn(),
}));
jest.mock<Record<string, unknown>>(
  "@/views/UpgradeWall/components/RestorePurchases",
  () => {
    const { createElement } = require("react");

    return {
      __esModule: true,
      default: () =>
        createElement("a", { "data-testid": "restore" }, "Restore"),
    };
  },
);

beforeAll(async () => {
  await initI18n(use(initReactI18next));
});

const render = (
  props: Partial<React.ComponentProps<typeof LegalFooter>> = {},
) =>
  renderToStaticMarkup(
    <LegalFooter periodSuffix="/yr" price="$39.99" trial={false} {...props} />,
  );

test("shows the renewal sentence with the store price, Terms, Privacy and Restore", () => {
  const html = render();

  expect(html).toContain("Renews automatically at $39.99/yr until you cancel");
  expect(html).toContain("App Store");
  expect(html).toContain('data-testid="upgrade-wall-terms"');
  expect(html).toContain('data-testid="upgrade-wall-privacy"');
  expect(html).toContain('data-testid="restore"');
});

test("says the renewal follows the free trial when there is one", () => {
  expect(render({ trial: true })).toContain("After the free trial");
});

test("leaves the renewal sentence out while no plan is picked, keeping the links", () => {
  const html = render({ price: null });

  expect(html).not.toContain("Renews automatically");
  expect(html).toContain('data-testid="upgrade-wall-terms"');
});

test("reads in Brazilian Portuguese", async () => {
  await changeLanguage("pt-BR");

  const html = render();

  expect(html).toContain("Renova automaticamente por $39.99/yr");
  expect(html).toContain("Termos de Uso");
  expect(html).toContain("Política de Privacidade");
});
