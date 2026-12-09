import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import SwipeBackButton from "./index";

/**
 * The rewind button used to put the card back on the phone and nothing else, so
 * the like stayed on the server. What is pinned now: a free user is sent to the
 * paywall, a premium one asks the server first, the card only comes back once
 * the server has taken the swipe back, a failure says so, and two taps in the
 * same frame make one request.
 *
 * Rendered through `react-dom/server` like the other suites here, with the
 * mutation's options and the button's handler parked where a test can call
 * them.
 */

type MutationOptions = {
  onError: (error: unknown, variables: { id: string }) => void;
  onSettled: () => void;
  onSuccess: (
    result: {
      remainingLikes?: number | null;
      undone: boolean;
    },
    variables: { id: string },
  ) => void;
};

const VARIABLES = { id: "dog-1" };

let mockLastCardId: string | undefined = "dog-1";
let mockPendingSwipeId: string | undefined;
let mockIsPending = false;
let mockIsPremium = true;
let mockOptions: MutationOptions | undefined;
let mockPress: (() => void) | undefined;
const mockMutate = jest.fn();
const mockDispatch = jest.fn();
const mockPush = jest.fn();
const mockAlert = jest.fn();

jest.mock<Record<string, unknown>>("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock<Record<string, unknown>>("react-native-magic-toast", () => ({
  magicToast: { alert: (...args: unknown[]) => mockAlert(...args) },
}));

jest.mock<Record<string, unknown>>("react-native-reanimated", () => {
  const { createElement } = require("react") as typeof React;

  return {
    __esModule: true,
    default: {
      View: ({ children }: { children?: React.ReactNode }) =>
        createElement("div", null, children),
    },
    SlideInRight: {},
    SlideOutRight: {},
  };
});

jest.mock<Record<string, unknown>>("react-native-unistyles", () => ({
  useUnistyles: () => ({ theme: { colors: { primary: "pink" } } }),
}));

jest.mock<Record<string, unknown>>("react-redux", () => ({
  useDispatch: () => mockDispatch,
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({
      dogs: {
        config: {
          lastCardId: mockLastCardId,
          pendingSwipeId: mockPendingSwipeId,
        },
      },
    }),
}));

jest.mock<Record<string, unknown>>(
  "@/assets/images/SwipeBackArrow.svg",
  () => ({
    __esModule: true,
    default: () => null,
  }),
);

jest.mock<Record<string, unknown>>("@/contexts/trpc-provider", () => ({
  api: {
    swipe: {
      undo: {
        useMutation: (options: MutationOptions) => {
          mockOptions = options;
          return { isPending: mockIsPending, mutate: mockMutate };
        },
      },
    },
  },
}));

jest.mock<Record<string, unknown>>("@/hooks/use-payments", () => ({
  usePlanStatus: () => (mockIsPremium ? "premium" : "free"),
}));

jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { track: jest.fn() },
}));

jest.mock<Record<string, unknown>>("@/store/reducers", () => ({
  Actions: {
    dogs: {
      swipe: {
        swipeBack: (payload: unknown) => ({ type: "SWIPE_BACK", payload }),
        swipeBackRefused: (payload: unknown) => ({
          type: "SWIPE_BACK_REFUSED",
          payload,
        }),
        remainingLikesUpdated: (payload: unknown) => ({
          type: "REMAINING_LIKES_UPDATED",
          payload,
        }),
      },
    },
  },
}));

jest.mock<Record<string, unknown>>("@/types/scene-name", () => ({
  SceneName: { UpgradeWall: "/upgrade-wall" },
}));

jest.mock<Record<string, unknown>>("./styles", () => {
  const { createElement } = require("react") as typeof React;

  return {
    styles: { container: {}, goBack: {} },
    GoBack: ({
      children,
      disabled,
      onPress,
    }: {
      children?: React.ReactNode;
      disabled?: boolean;
      onPress: () => void;
    }) => {
      mockPress = onPress;
      return createElement(
        "button",
        { type: "button", disabled: Boolean(disabled) },
        children,
      );
    },
  };
});

beforeEach(() => {
  mockLastCardId = "dog-1";
  mockPendingSwipeId = undefined;
  mockIsPending = false;
  mockIsPremium = true;
  mockOptions = undefined;
  mockPress = undefined;
  mockMutate.mockClear();
  mockDispatch.mockClear();
  mockPush.mockClear();
  mockAlert.mockClear();
});

const render = () => renderToStaticMarkup(<SwipeBackButton />);

test("renders nothing until there is a swipe to take back", () => {
  mockLastCardId = undefined;

  expect(render()).toBe("");
});

test("sends a free user to the paywall without asking the server", () => {
  mockIsPremium = false;
  render();

  mockPress?.();

  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/upgrade-wall",
    params: { trigger: "swipe_back" },
  });
  expect(mockMutate).not.toHaveBeenCalled();
});

test("asks the server to undo the card just swiped, and keeps it gone meanwhile", () => {
  render();

  mockPress?.();

  expect(mockMutate).toHaveBeenCalledWith({ id: "dog-1" });
  expect(mockDispatch).not.toHaveBeenCalled();
});

test("brings the card back, and the like, once the server has undone it", () => {
  render();
  mockPress?.();

  mockOptions?.onSuccess({ remainingLikes: 7, undone: true }, VARIABLES);

  expect(mockDispatch).toHaveBeenCalledWith({
    type: "SWIPE_BACK",
    payload: { id: "dog-1" },
  });
  expect(mockDispatch).toHaveBeenCalledWith({
    type: "REMAINING_LIKES_UPDATED",
    payload: { remainingLikes: 7 },
  });
  expect(mockAlert).not.toHaveBeenCalled();
});

test("leaves the card gone when the server had nothing to undo", () => {
  render();
  mockPress?.();

  mockOptions?.onSuccess({ remainingLikes: 7, undone: false }, VARIABLES);

  // The card is gone for good: it is dropped, not brought back.
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(mockDispatch).toHaveBeenCalledWith({
    type: "SWIPE_BACK_REFUSED",
    payload: { id: "dog-1" },
  });
  expect(mockAlert).toHaveBeenCalledWith("swipeBack.unavailable");
});

test("rolls back with a toast when the request fails", () => {
  render();
  mockPress?.();

  mockOptions?.onError(new Error("offline"), VARIABLES);

  expect(mockDispatch).not.toHaveBeenCalled();
  expect(mockAlert).toHaveBeenCalledWith("swipeBack.failed");
});

test("explains a refusal because the swipe made a match", () => {
  render();
  mockPress?.();

  mockOptions?.onError(
    {
      data: {
        error: { error_code: "SWIPE_UNDO_NOT_ALLOWED", reason: "match" },
      },
    },
    VARIABLES,
  );

  expect(mockAlert).toHaveBeenCalledWith("swipeBack.matched");
});

test("makes one request for two taps in the same frame", () => {
  render();

  mockPress?.();
  mockPress?.();

  expect(mockMutate).toHaveBeenCalledTimes(1);
});

test("takes a new tap once the first request has settled", () => {
  render();
  mockPress?.();
  mockOptions?.onSettled();

  mockPress?.();

  expect(mockMutate).toHaveBeenCalledTimes(2);
});

test("is disabled and sends nothing while the swipe is still on its way", () => {
  mockPendingSwipeId = "dog-1";

  expect(render()).toContain("disabled");

  mockPress?.();

  expect(mockMutate).not.toHaveBeenCalled();
});

test("is enabled once no swipe is pending", () => {
  expect(render()).not.toContain("disabled");
});

test.each(["expired", "not_latest"])(
  "drops the card for good when the server says the swipe is %s",
  (reason) => {
    render();
    mockPress?.();

    mockOptions?.onError(
      { data: { error: { error_code: "SWIPE_UNDO_NOT_ALLOWED", reason } } },
      VARIABLES,
    );

    expect(mockDispatch).toHaveBeenCalledWith({
      type: "SWIPE_BACK_REFUSED",
      payload: { id: "dog-1" },
    });
    expect(mockAlert).toHaveBeenCalledWith("swipeBack.unavailable");
  },
);

test("sends a lapsed Premium user to the paywall instead of a toast", () => {
  render();
  mockPress?.();

  mockOptions?.onError(
    { data: { error: { error_code: "PREMIUM_REQUIRED" } } },
    VARIABLES,
  );

  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/upgrade-wall",
    params: { trigger: "swipe_back" },
  });
  expect(mockAlert).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalled();
});
