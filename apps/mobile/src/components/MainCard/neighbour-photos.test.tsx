import type { SwipeDog } from "@/store/reducers/dogs/swipe";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * On Android a prefetched photo is decoded at another size than the card asks
 * for, so it is never read from memory. The top card mounts the photos around
 * the current one instead, and iOS keeps prefetching. What is pinned here: who
 * mounts what, that a neighbour is neither visible nor announced, and that each
 * platform warms photos in one way only.
 */

type PictureProps = {
  source: { uri?: string };
  style?: unknown;
  importantForAccessibility?: string;
  onError?: () => void;
};

let mockOS = "android";
const mockPictures: PictureProps[] = [];
const mockPrefetch = jest.fn((_urls: string[]) => Promise.resolve(true));

jest.mock<Record<string, unknown>>("react-native", () => ({
  Platform: {
    get OS() {
      return mockOS;
    },
  },
  Pressable: () => null,
  View: ({ children }: { children?: React.ReactNode }) => children,
}));

jest.mock<Record<string, unknown>>("expo-image", () => ({
  Image: { prefetch: (urls: string[]) => mockPrefetch(urls) },
}));

jest.mock<Record<string, unknown>>("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock<Record<string, unknown>>("react-native-reanimated", () => ({
  useAnimatedStyle: () => ({}),
  useReducedMotion: () => false,
  useSharedValue: (value: number) => ({ value }),
}));

jest.mock<Record<string, unknown>>("react-redux", () => ({
  useSelector: () => "https://a/next-card.webp",
}));

// Effects do not run under `react-dom/server`, so they run inline here.
jest.mock<Record<string, unknown>>("react", () => ({
  ...jest.requireActual<Record<string, unknown>>("react"),
  useEffect: (effect: () => void) => effect(),
}));

jest.mock<Record<string, unknown>>("@/components/pressable-area", () => ({
  PressableArea: () => null,
}));
jest.mock<Record<string, unknown>>("@/contexts/trcp-context", () => ({}));
jest.mock<Record<string, unknown>>("@/services/analytics", () => ({}));
jest.mock<Record<string, unknown>>("@/services/haptics", () => ({}));
jest.mock<Record<string, unknown>>("@/store/selectors", () => ({}));
jest.mock<Record<string, unknown>>("./components/Distance", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock<Record<string, unknown>>("./components/Pagination", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock<Record<string, unknown>>("./components/PersonalInfo", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock<Record<string, unknown>>("./styles", () => ({
  Container: ({ children }: { children?: React.ReactNode }) => children,
  Picture: (props: PictureProps) => {
    mockPictures.push(props);
    return null;
  },
  Scrim: () => null,
  styles: { neighbour: "neighbour" },
}));

import VisitingCard from ".";

const dog = {
  id: "dog",
  images: [0, 1, 2, 3].map((n) => ({
    id: `photo-${n}`,
    url: `https://a/${n}.webp`,
    blurhash: "hash",
  })),
} as unknown as SwipeDog;

const renderCard = (
  os: string,
  props: { isTopCard?: boolean; startImageIndex?: number },
) => {
  mockOS = os;
  mockPictures.length = 0;
  renderToStaticMarkup(<VisitingCard dog={dog} {...props} />);

  return mockPictures.map(({ source, style, importantForAccessibility }) => ({
    uri: source.uri,
    hidden: style === "neighbour",
    announced: importantForAccessibility !== "no-hide-descendants",
  }));
};

const shown = (n: number) => ({
  uri: `https://a/${n}.webp`,
  hidden: false,
  announced: true,
});
const neighbour = (n: number) => ({
  uri: `https://a/${n}.webp`,
  hidden: true,
  announced: false,
});

test("the top card on Android mounts the photos around the current one", () => {
  expect(renderCard("android", { isTopCard: true })).toStrictEqual([
    shown(0),
    neighbour(1),
  ]);
  expect(
    renderCard("android", { isTopCard: true, startImageIndex: 2 }),
  ).toStrictEqual([neighbour(1), shown(2), neighbour(3)]);
  expect(mockPrefetch).not.toHaveBeenCalled();
});

test("every other card on Android mounts one photo and warms nothing", () => {
  expect(renderCard("android", { startImageIndex: 1 })).toStrictEqual([
    shown(1),
  ]);
  expect(mockPrefetch).not.toHaveBeenCalled();
});

test("iOS mounts one photo and prefetches the next two, as before", () => {
  expect(renderCard("ios", { isTopCard: true })).toStrictEqual([shown(0)]);
  expect(mockPictures[0]?.onError).toBeUndefined();
  expect(mockPrefetch).toHaveBeenCalledWith([
    "https://a/1.webp",
    "https://a/next-card.webp",
  ]);
});
