import * as React from "react";

/**
 * Every `onValuesChange` re-renders the whole Preferences form, so a thumb
 * only reports a value when it differs from the last one it reported.
 */

type Callbacks = {
  onStart: () => void;
  onUpdate: (event: { translationX: number }) => void;
  onFinalize: () => void;
  onTouchesDown: () => void;
};

/** One entry per thumb, in render order. */
const mockThumbs: Callbacks[] = [];

jest.mock<Record<string, unknown>>("react-native-gesture-handler", () => ({
  Gesture: {
    Pan: () => {
      const callbacks: Record<string, unknown> = {};
      const builder: unknown = new Proxy(callbacks, {
        get: (target, key: string) =>
          key in target
            ? target[key]
            : (callback: unknown) => {
                target[key] = callback;
                return builder;
              },
      });
      return builder;
    },
  },
  GestureDetector: ({ gesture }: { gesture: Callbacks }) => {
    mockThumbs.push(gesture);
    return null;
  },
}));

jest.mock<Record<string, unknown>>("react-native-reanimated", () => ({
  __esModule: true,
  default: { View: () => null },
  runOnJS: (fn: unknown) => fn,
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: unknown) => ({ value }),
  withSpring: (value: unknown) => value,
}));

jest.mock<Record<string, unknown>>("react-native", () => ({
  View: ({ children }: { children?: React.ReactNode }) => children,
}));

jest.mock<Record<string, unknown>>(
  "react-native-unistyles/components/native/View",
  () => ({
    View: ({ children }: { children?: React.ReactNode }) => children,
  }),
);

jest.mock<Record<string, unknown>>("@/components/text", () => ({
  Text: ({ children }: { children?: React.ReactNode }) => children,
}));

jest.mock<Record<string, unknown>>("@/hooks/use-disable-swipe-back", () => ({
  useDisableSwipeBack: () => () => undefined,
}));

jest.mock<Record<string, unknown>>("./styles", () => ({ styles: {} }));

import { renderToStaticMarkup } from "react-dom/server";

import { Slider } from ".";

// max 99 expands to 100, so one point of track is exactly one unit of value.
const render = (values: number[]) => {
  mockThumbs.length = 0;
  const onValuesChange = jest.fn();
  renderToStaticMarkup(
    <Slider.Root
      values={values}
      min={0}
      max={99}
      sliderLength={100}
      onValuesChange={onValuesChange}
    />,
  );

  return { onValuesChange, sent: () => onValuesChange.mock.calls.flat() };
};

const drag = (thumb: Callbacks, translations: number[]) => {
  thumb.onTouchesDown();
  thumb.onStart();
  for (const translationX of translations) thumb.onUpdate({ translationX });
  thumb.onFinalize();
};

describe("a slider drag", () => {
  it("reports each value once, including the first and the last", () => {
    const { sent } = render([10]);

    drag(mockThumbs[0]!, [0, 0.2, 0.4, 1, 1.2, 2, 2.3]);

    expect(sent()).toStrictEqual([[10], [11], [12]]);
  });

  it("forgets the previous drag, since the value may have been reset", () => {
    const { sent } = render([10]);

    drag(mockThumbs[0]!, [5]);
    drag(mockThumbs[0]!, [0]);

    expect(sent()).toStrictEqual([[15], [15]]);
  });

  it("keeps both thumbs' values when they move before a re-render", () => {
    const { sent } = render([10, 50]);
    const [lower, upper] = mockThumbs as [Callbacks, Callbacks];

    for (const thumb of [lower, upper]) {
      thumb.onTouchesDown();
      thumb.onStart();
    }
    lower.onUpdate({ translationX: 5 });
    upper.onUpdate({ translationX: 5 });

    expect(sent().at(-1)).toStrictEqual([15, 55]);
  });
});
