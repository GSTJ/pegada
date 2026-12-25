import type { ShareableDog } from "@/components/DogShareOptions/types";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { router } from "expo-router";

import enTranslation from "@pegada/shared/i18n/locales/en/translation.json";
import ptBrTranslation from "@pegada/shared/i18n/locales/pt-BR/translation.json";

import { showDogShareOptions } from "@/components/DogShareOptions";
import {
  trackSharePromptTapped,
  useSharePromptShown,
} from "@/components/SharePromptCard/tracking";
import { analytics } from "@/services/analytics";
import { storeData } from "@/services/storage";

import SwipeRequestFeedback from "./index";

/**
 * This screen renders behind the deck on every visit to the swipe tab, not
 * only when the deck runs out — the cards are stacked on top of it in
 * `views/(tabs)/Swipe/index.tsx`. Two things are pinned here: the whole
 * empty state is in the tree only when the deck is genuinely empty, and the
 * screen offers exactly one action plus one way out.
 *
 * The share ask reuses the share prompt's funnel (`Share Prompt Shown` /
 * `Share Prompt Tapped` with the `empty_deck` placement) rather than opening
 * a second one, so the readout joins straight to `Share Completed`.
 *
 * Rendering goes through `react-dom/server`, matching the other suites in
 * this package: there is no React Native renderer here, so the RN-flavoured
 * imports are stubbed and the two pressables park their handlers where a
 * test can reach them. Effects do not run under server rendering, so
 * `Share Prompt Shown` is asserted through the hook call the card's own
 * suite uses. Names are `mock`-prefixed because jest hoists the factories.
 */

type RequestState = {
  loading: boolean;
  error: boolean;
  data: { id: string }[];
};

const mockHandlers = new Map<string, () => void>();
const mockDispatch = jest.fn();

const mockDog: ShareableDog = {
  id: "dog-1",
  name: "Rex do Campo",
  bio: null,
  birthDate: null,
  breed: null,
  gender: "MALE",
  images: [],
};

let mockRequest: RequestState = { loading: false, error: false, data: [] };
let mockLastCardId: string | undefined;
let mockOffline = false;
let mockDogData: ShareableDog | undefined = mockDog;
let mockDeckMeta: Record<string, unknown> | undefined;
let mockAlertRequestedAt: Date | null = null;
let mockAlertMutationSucceeded = false;

const mockRequestAlert = jest.fn();
const mockUpdateDog = jest.fn();
const mockSetMeData = jest.fn();
const mockSetDogData = jest.fn();
const mockAlert = jest.fn();
const mockRefetch = jest.fn(() => ({ type: "refetch" }));
let mockMutationOptions: Record<string, (...args: unknown[]) => void> = {};
let mockAlertOptions: Record<string, (...args: unknown[]) => void> = {};

jest.mock<Record<string, unknown>>("@/contexts/trpc-provider", () => ({
  api: {
    useUtils: () => ({
      myDog: { get: { setData: mockSetDogData } },
      user: { me: { setData: mockSetMeData } },
    }),
    myDog: {
      get: { useQuery: () => ({ data: mockDogData }) },
      update: {
        useMutation: (
          options: Record<string, (...args: unknown[]) => void>,
        ) => {
          mockMutationOptions = options;
          return { isPending: false, mutate: mockUpdateDog };
        },
      },
    },
    user: {
      me: {
        useQuery: () => ({
          data: { newDogsAlertRequestedAt: mockAlertRequestedAt },
          isPending: false,
        }),
      },
      requestNewDogsAlert: {
        useMutation: (
          options: Record<string, (...args: unknown[]) => void>,
        ) => {
          mockAlertOptions = options;
          return {
            isPending: false,
            isSuccess: mockAlertMutationSucceeded,
            mutate: mockRequestAlert,
          };
        },
      },
    },
  },
}));

jest.mock<Record<string, unknown>>("react-native-magic-toast", () => ({
  magicToast: { alert: (...args: unknown[]) => mockAlert(...args) },
}));

// Prop-dropping stub rather than a bare host string: RN props like `testID`
// are not DOM attributes, and react-dom reports each one through
// `console.error`.
jest.mock<Record<string, unknown>>("react-native", () => {
  const { createElement } = require("react") as typeof React;

  return {
    View: ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children),
  };
});

jest.mock<Record<string, unknown>>("./styles", () => {
  const { createElement } = require("react") as typeof React;
  const passthrough =
    (tag: string) =>
    ({ children }: { children?: React.ReactNode }) =>
      createElement(tag, null, children);

  return {
    styles: {
      container: {},
      scroll: {},
      emptyAnimation: {},
      logoLoading: {},
      column: {},
      illustration: {},
      title: {},
      description: {},
      actions: {},
      preferencesLink: {},
      preferencesLinkLabel: {},
    },
    Container: passthrough("div"),
    EmptyAnimation: passthrough("div"),
    LogoLoading: passthrough("div"),
    Title: passthrough("span"),
    Description: passthrough("span"),
    LinkLabel: passthrough("span"),
    LinkPressable: ({
      children,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      onPress: () => void;
      testID: string;
    }) => {
      mockHandlers.set(testID, onPress);
      return createElement("div", null, children);
    },
  };
});

jest.mock<Record<string, unknown>>("@/components/NetworkBoundary", () => ({
  OfflineComponent: () => "offline-screen",
  RequestErrorComponent: () => "error-screen",
  useIsOffline: () => mockOffline,
}));

jest.mock<Record<string, unknown>>(
  "@/components/NetworkBoundary/styles",
  () => {
    const { createElement } = require("react") as typeof React;
    const passthrough = ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children);

    return { Container: passthrough, Content: passthrough };
  },
);

jest.mock<Record<string, unknown>>("@/components/Button", () => {
  const { createElement } = require("react") as typeof React;

  return {
    Button: ({
      children,
      disabled,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      disabled?: boolean;
      onPress: () => void;
      testID: string;
    }) => {
      mockHandlers.set(testID, onPress);
      return createElement(
        "button",
        { type: "button", disabled, "data-testid": testID },
        children,
      );
    },
  };
});

jest.mock<Record<string, unknown>>("@/components/DogShareOptions", () => ({
  showDogShareOptions: jest.fn(),
}));

jest.mock<Record<string, unknown>>(
  "@/components/SharePromptCard/tracking",
  () => ({
    trackSharePromptTapped: jest.fn(),
    useSharePromptShown: jest.fn(),
  }),
);

jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { track: jest.fn() },
}));

// The opt-in this screen used to write is gone; the mock stays so the test
// below can prove nothing reaches for it any more.
jest.mock<Record<string, unknown>>("@/services/storage", () => ({
  StorageKeys: {},
  getData: jest.fn(),
  storeData: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/store/reducers", () => ({
  Actions: { dogs: { list: { refetch: () => mockRefetch() } } },
}));

jest.mock<Record<string, unknown>>("@/types/scene-name", () => ({
  SceneName: { Preferences: "/preferences" },
}));

jest.mock<Record<string, unknown>>("expo-router", () => ({
  router: { push: jest.fn() },
}));

jest.mock<Record<string, unknown>>("expo-localization", () => ({
  getLocales: () => [{ measurementSystem: "metric" }],
}));

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "en" },
    t: (key: string, options?: Record<string, unknown>) =>
      options && Object.keys(options).length > 0
        ? `${key}|${Object.values(options).join("|")}`
        : key,
  }),
}));

jest.mock<Record<string, unknown>>("react-native-reanimated", () => {
  const { createElement } = require("react") as typeof React;

  return {
    __esModule: true,
    default: {
      View: ({ children }: { children?: React.ReactNode }) =>
        createElement("div", null, children),
    },
    FadeInDown: {},
    FadeOutDown: {},
  };
});

// The real `getActiveCards` runs against this state, so the swipe-back rule
// it encodes (the dog just swiped stays in `data` and only leaves the active
// cards) is exercised here rather than restated.
jest.mock<Record<string, unknown>>("react-redux", () => ({
  useDispatch: () => mockDispatch,
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({
      dogs: {
        request: mockRequest,
        config: { lastCardId: mockLastCardId, deckMeta: mockDeckMeta },
      },
    }),
}));

const mockShowDogShareOptions = jest.mocked(showDogShareOptions);
const mockTrackTapped = jest.mocked(trackSharePromptTapped);
const mockUseShown = jest.mocked(useSharePromptShown);
const mockTrack = jest.mocked(analytics.track);
const mockStoreData = jest.mocked(storeData);
const mockRouterPush = jest.mocked(router.push);

beforeEach(() => {
  mockHandlers.clear();
  mockRequest = { loading: false, error: false, data: [] };
  mockLastCardId = undefined;
  mockOffline = false;
  mockDogData = mockDog;
  mockDeckMeta = undefined;
  mockAlertRequestedAt = null;
  mockAlertMutationSucceeded = false;
  mockMutationOptions = {};
  mockAlertOptions = {};
  mockRequestAlert.mockClear();
  mockUpdateDog.mockClear();
  mockSetMeData.mockClear();
  mockSetDogData.mockClear();
  mockAlert.mockClear();
  mockDispatch.mockClear();
  mockTrack.mockClear();
});

test("says one thing and offers one action and one way out", () => {
  const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  expect(html).toContain("swipeRequestFeedback.emptyTitle");
  expect(html).toContain("swipeRequestFeedback.emptyDescription");
  expect(html).toContain("swipeRequestFeedback.preferencesLink");
  expect(mockHandlers.has("empty-deck-share")).toBe(true);
  expect(mockHandlers.has("empty-deck-preferences")).toBe(true);
});

// Four competing calls to action was the problem this screen had. The invite
// fake door lives in the share sheet, and the new-dogs alert is the
// re-engagement cron's job, so neither is a control here any more.
test("drops the invite and notify controls", () => {
  const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  expect(html).not.toContain("inviteFriend");
  expect(html).not.toContain("notifyNewDogs");
  expect(html).not.toContain("share-prompt-card");
  expect(mockStoreData).not.toHaveBeenCalled();
});

test("names the dog on the share button", () => {
  const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  // A two-word name in a button label is the owner's, not the dog's.
  expect(html).toContain("swipeRequestFeedback.shareButtonMale|Rex");
});

test("uses the feminine article for a female dog", () => {
  mockDogData = { ...mockDog, gender: "FEMALE", name: "Bella" };

  const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  expect(html).toContain("swipeRequestFeedback.shareButtonFemale|Bella");
});

test("reports the share ask as shown for this placement and dog", () => {
  renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  expect(mockUseShown).toHaveBeenCalledWith("empty_deck", "dog-1");
});

test("tracks the share tap once and opens the sheet for this placement", () => {
  renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  mockHandlers.get("empty-deck-share")?.();

  expect(mockTrackTapped).toHaveBeenCalledWith("empty_deck", "dog-1");
  expect(mockShowDogShareOptions).toHaveBeenCalledWith(mockDog, "empty_deck");
  // An `Empty Deck Action Tapped` alongside the share funnel's own event
  // would count the same tap twice in the readout.
  expect(mockTrack).not.toHaveBeenCalled();
});

test("counts the preferences link and navigates to preferences", () => {
  renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  mockHandlers.get("empty-deck-preferences")?.();

  expect(mockTrack).toHaveBeenCalledWith({
    event_type: "Empty Deck Action Tapped",
    event_properties: { action: "preferences" },
  });
  expect(mockRouterPush).toHaveBeenCalledWith("/preferences");
});

// The label names the dog, so there is nothing to render before it arrives.
test("holds the share button back until the dog is known", () => {
  mockDogData = undefined;

  const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  expect(html).toContain("swipeRequestFeedback.emptyTitle");
  expect(mockHandlers.has("empty-deck-share")).toBe(false);
  expect(mockUseShown).toHaveBeenCalledWith("empty_deck", undefined);
});

test("renders nothing at all while cards are still on the deck", () => {
  mockRequest = { loading: false, error: false, data: [{ id: "dog-1" }] };

  const html = renderToStaticMarkup(
    <SwipeRequestFeedback deckIsEmpty={false} />,
  );

  // The whole empty state stays out of the tree behind a full deck, which is
  // what keeps `Share Prompt Shown` off a prompt nobody saw.
  expect(html).not.toContain("swipeRequestFeedback.emptyTitle");
  expect(mockUseShown).not.toHaveBeenCalled();
});

test("keeps the share ask out of the tree while the deck is loading", () => {
  mockRequest = { loading: true, error: false, data: [] };

  const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

  expect(html).not.toContain("swipeRequestFeedback.emptyTitle");
  expect(mockUseShown).not.toHaveBeenCalled();
});

// Behind the deck these are invisible, and each one loops an animation.
describe.each([
  ["loading-logo", { loading: true, error: false }, false],
  ["offline-screen", { loading: false, error: false }, true],
  ["error-screen", { loading: false, error: true }, false],
])("%s", (screen, state, offline) => {
  const render = (ids: string[]) => {
    mockRequest = { ...state, data: ids.map((id) => ({ id })) };
    mockOffline = offline;

    return renderToStaticMarkup(
      <SwipeRequestFeedback deckIsEmpty={ids.length === 0} />,
    );
  };

  // The loading logo is the only one of the three that is not its own component.
  const shown = screen === "loading-logo" ? "<div><div></div></div>" : screen;

  it("is not mounted while a second card covers it", () => {
    expect(render(["dog-1", "dog-2"])).toBe("");
  });

  it("is there for the last card to uncover, and on an empty deck", () => {
    expect(render(["dog-1"])).toBe(shown);
    expect(render([])).toBe(shown);
  });
});

// The screen is one line of copy and one button. Emoji in either read as
// filler next to a single clear ask, and they are what the copy leaned on
// when it had four things to say.
test.each([
  ["pt-BR", ptBrTranslation],
  ["en", enTranslation],
])("keeps %s copy free of emoji", (_locale, translation) => {
  const copy = Object.values(translation.swipeRequestFeedback).join(" ");

  expect(copy).not.toMatch(/\p{Extended_Pictographic}/u);
});

describe("by what the server measured", () => {
  const meta = {
    city: "Ribeirão Preto",
    farthestServedKm: null,
    preferredRadiusKm: 25,
    reachedAnywhere: false,
    reason: null,
    supply: null,
  };

  it("keeps the original message when the server named no reason", () => {
    mockDeckMeta = { ...meta, reason: null };

    const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

    expect(html).toContain("swipeRequestFeedback.emptyTitle");
    expect(html).toContain("swipeRequestFeedback.emptyDescription");
    expect(mockHandlers.has("empty-deck-share")).toBe(true);
    expect(mockHandlers.has("empty-deck-widen")).toBe(false);
    expect(mockHandlers.has("empty-deck-notify")).toBe(false);
  });

  describe("tight filters", () => {
    beforeEach(() => {
      mockDeckMeta = {
        ...meta,
        reason: "filters",
        supply: { within10km: 4, within25km: 12, within50km: 20 },
      };
    });

    it("says so and offers the next step on the ladder", () => {
      const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(html).toContain("swipeRequestFeedback.filtersTitle");
      expect(html).toContain("swipeRequestFeedback.filtersDescription");
      // 25 km is the radius now, so 50 is the next step.
      expect(html).toContain("swipeRequestFeedback.widenButton|50\u00A0km");
      expect(html).not.toContain("swipeRequestFeedback.emptyTitle");
      expect(mockHandlers.has("empty-deck-preferences")).toBe(true);
      expect(mockHandlers.has("empty-deck-notify")).toBe(false);
    });

    it("widens the preference in one tap and loads the deck again", () => {
      renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      mockHandlers.get("empty-deck-widen")?.();

      expect(mockUpdateDog).toHaveBeenCalledTimes(1);
      expect(mockUpdateDog).toHaveBeenCalledWith({ preferredMaxDistance: 50 });
      expect(mockTrack).toHaveBeenCalledWith({
        event_type: "Empty Deck Action Tapped",
        event_properties: { action: "widen_radius" },
      });

      // Nothing reloads until the server has taken the new radius.
      expect(mockDispatch).not.toHaveBeenCalled();
      const savedDog = { id: "dog-1", preferredMaxDistance: 50 };
      mockMutationOptions.onSuccess?.(savedDog);

      expect(mockSetDogData).toHaveBeenCalledWith(undefined, savedDog);
      expect(mockDispatch).toHaveBeenCalledWith({ type: "refetch" });
    });

    it("tells the person when the widening did not save", () => {
      renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      mockMutationOptions.onError?.();

      expect(mockAlert).toHaveBeenCalledWith("common.somethingWrong");
      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it("sends someone with attribute preferences to loosen them", () => {
      mockDogData = { ...mockDog, preferredColor: "BLACK" } as ShareableDog;

      const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(html).toContain("swipeRequestFeedback.filtersButton");
      expect(mockHandlers.has("empty-deck-preferences")).toBe(false);

      mockHandlers.get("empty-deck-loosen")?.();

      expect(mockTrack).toHaveBeenCalledWith({
        event_type: "Empty Deck Action Tapped",
        event_properties: { action: "loosen_filters" },
      });
      expect(router.push).toHaveBeenCalledWith("/preferences");
    });

    it("offers no wider radius once the server already went everywhere", () => {
      mockDeckMeta = { ...mockDeckMeta, reachedAnywhere: true };

      const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(html).toContain("swipeRequestFeedback.filtersTitle");
      expect(html).not.toContain("swipeRequestFeedback.widenButton");
      expect(mockHandlers.has("empty-deck-widen")).toBe(false);
    });

    it("offers no widening to someone with no radius, or at the widest step", () => {
      for (const preferredRadiusKm of [null, 300]) {
        mockDeckMeta = { ...meta, preferredRadiusKm, reason: "filters" };
        mockHandlers.clear();

        const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

        expect(html).toContain("swipeRequestFeedback.filtersTitle");
        expect(mockHandlers.has("empty-deck-widen")).toBe(false);
        expect(mockHandlers.has("empty-deck-preferences")).toBe(true);
      }
    });
  });

  describe("a thin city", () => {
    beforeEach(() => {
      mockDeckMeta = {
        ...meta,
        reason: "sparse",
        supply: { within10km: 2, within25km: 7, within50km: 9 },
      };
    });

    it("names the city and the real count, then the invite and the alert", () => {
      const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(html).toContain("swipeRequestFeedback.sparseTitle|Ribeirão Preto");
      expect(html).toContain("swipeRequestFeedback.sparseCount|7|25\u00A0km");
      expect(html).toContain("swipeRequestFeedback.notifyButton");
      expect(mockHandlers.has("empty-deck-share")).toBe(true);
      expect(mockHandlers.has("empty-deck-notify")).toBe(true);
      // A thin city has no filter to loosen.
      expect(mockHandlers.has("empty-deck-preferences")).toBe(false);
      expect(mockHandlers.has("empty-deck-widen")).toBe(false);
    });

    it("says nothing the server did not count when nobody is near", () => {
      mockDeckMeta = {
        ...meta,
        reason: "sparse",
        supply: { within10km: 0, within25km: 0, within50km: 0 },
      };

      const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(html).toContain("swipeRequestFeedback.sparseFirst");
      expect(html).not.toContain("swipeRequestFeedback.sparseCount");
    });

    it("still reads right when the city is not known", () => {
      mockDeckMeta = { ...meta, city: null, reason: "sparse" };

      const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(html).toContain("swipeRequestFeedback.sparseTitleNoCity");
    });

    it("asks to be notified once, and the button settles on the answer", () => {
      const before = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);
      expect(before).toContain("swipeRequestFeedback.notifyButton");
      expect(before).not.toContain("disabled");

      mockHandlers.get("empty-deck-notify")?.();

      expect(mockRequestAlert).toHaveBeenCalledTimes(1);
      expect(mockTrack).toHaveBeenCalledWith({
        event_type: "Empty Deck Action Tapped",
        event_properties: { action: "notify_me" },
      });

      // The mutation came back: the label flips and the button is spent.
      mockAlertMutationSucceeded = true;
      mockHandlers.clear();
      const after = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(after).toContain("swipeRequestFeedback.notifyDone");
      expect(after).toContain("disabled");
    });

    it("remembers a request made earlier, on this or another device", () => {
      mockAlertRequestedAt = new Date("2026-12-01T10:00:00Z");

      const html = renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(html).toContain("swipeRequestFeedback.notifyDone");
      expect(html).toContain("disabled");
    });

    it("keeps the answer in the user cache once the server has it", () => {
      renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      expect(mockSetMeData).not.toHaveBeenCalled();
      mockAlertOptions.onSuccess?.();

      expect(mockSetMeData).toHaveBeenCalledWith(undefined, {
        newDogsAlertRequestedAt: expect.any(Date),
      });
    });

    it("tells the person when the request did not save", () => {
      renderToStaticMarkup(<SwipeRequestFeedback deckIsEmpty />);

      mockAlertOptions.onError?.();

      expect(mockAlert).toHaveBeenCalledWith("common.somethingWrong");
    });
  });
});
