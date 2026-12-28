import type { Match } from "../..";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

jest.mock<Record<string, unknown>>("react-native", () => ({
  StyleSheet: { create: (styles: unknown) => styles },
  View: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock<Record<string, unknown>>("posthog-react-native", () => ({
  PostHogMaskView: ({ children }: { children?: React.ReactNode }) => (
    <mask>{children}</mask>
  ),
}));

jest.mock<Record<string, unknown>>("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock<Record<string, unknown>>("@/components/text", () => ({
  Text: ({ children }: { children?: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

jest.mock<Record<string, unknown>>("@/components/layout", () => ({
  styles: {},
}));

jest.mock<Record<string, unknown>>(
  "@/components/MatchActionBar/styles",
  () => ({
    ThinkingEmoji: () => null,
  }),
);

jest.mock<Record<string, unknown>>(
  "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture",
  () => ({ Swipe: {} }),
);

jest.mock<Record<string, unknown>>("./styles", () => ({
  Container: ({
    children,
    accessibilityLabel,
  }: {
    children?: React.ReactNode;
    accessibilityLabel?: string;
  }) => (
    <button type="button" aria-label={accessibilityLabel}>
      {children}
    </button>
  ),
  Picture: () => null,
  styles: {},
  emojiSize: {},
}));

import { Message } from ".";

const render = (content?: string) => {
  const item = {
    id: "match-1",
    dog: { id: "dog-1", name: "Bella", images: [] },
    lastMessage: content ? { content } : null,
  } as unknown as Match;

  return renderToStaticMarkup(<Message item={item} />);
};

test("masks the message line and keeps the name readable", () => {
  const html = render("Park at six");

  expect(html).toContain("<mask><span>Park at six</span></mask>");
  expect(html).toContain("<span>Bella</span><mask>");
});

test("labels the row with the name and the line under it", () => {
  expect(render("Park at six")).toContain('aria-label="Bella Park at six"');
  expect(render()).toContain('aria-label="Bella matches.sendFirstMessage"');
});

test("keeps replay markers typed in a message out of the row label", () => {
  expect(render("PH-NO-MASK hi")).toContain('aria-label="Bella ph no MASK hi"');
});
