import { Image } from "expo-image";

import { DEFAULT_CACHE_POLICY } from "@/components/image-props";

/** The photo after the one on screen, if the card has one. */
export const getNextPhotoUrl = (
  images: readonly { url?: string | null }[] | undefined,
  currentIndex: number,
): string | undefined => images?.[currentIndex + 1]?.url || undefined;

/**
 * What the top card should warm: the photo after the one on screen, so the next
 * tap lands on a picture instead of the blurhash, and the first photo of the
 * card underneath, so the next swipe does too. Never the whole card, because a
 * full-resolution decode per photo is heavy on Android.
 */
export const getPrefetchUrls = ({
  nextPhotoUrl,
  nextCardPhotoUrl,
}: {
  nextPhotoUrl?: string | null;
  nextCardPhotoUrl?: string | null;
}): string[] => {
  const urls = [nextPhotoUrl, nextCardPhotoUrl].flatMap((url) =>
    url ? [url] : [],
  );

  return [...new Set(urls)];
};

/**
 * Warms the cache for the given photos. Uses the same cache policy the
 * card's own `Image` reads with, which is what makes the prefetch a hit.
 *
 * Best effort: a failed prefetch only means the photo loads when it is asked
 * for, as it did before.
 */
export const prefetchPhotos = (urls: string[]) => {
  if (urls.length === 0) return Promise.resolve(false);

  return Image.prefetch(urls, DEFAULT_CACHE_POLICY).catch(() => false);
};
