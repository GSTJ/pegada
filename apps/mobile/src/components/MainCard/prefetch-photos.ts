import { Image } from "expo-image";

import { DEFAULT_CACHE_POLICY } from "@/components/image-props";

/**
 * The photos a card mounts: the one on screen and, with `keepNeighbours`, the
 * one before and the one after. Never the whole card, because a decode per
 * photo is heavy on Android.
 *
 * Neighbours are how the top card warms its photos on Android, where a
 * prefetch cannot: `Image.prefetch` decodes at the photo's own size, the
 * decoded size is part of the memory cache key there, and a view asks for its
 * own size. A prefetched photo was never read from memory, so each tap decoded
 * it a second time and the first decode was wasted. A mounted view asks for the
 * right size, and the tap only has to show it.
 *
 * The photo before stays for the way back. It costs no extra decode, and
 * without it going back flashes a blank card: the photo is usually still in
 * memory, but a new view has to mount and fade it in.
 *
 * On iOS the size is not part of the key and the prefetch is a hit, so it
 * stays.
 *
 * A neighbour that failed to load is left out, so the tap that reaches it
 * mounts it again and asks for it again.
 */
export const getMountedPhotos = <Photo extends { id: string }>(
  images: readonly Photo[],
  currentIndex: number,
  {
    keepNeighbours,
    failedIds,
  }: { keepNeighbours: boolean; failedIds: readonly string[] },
): Photo[] =>
  images.filter((photo, index) => {
    if (index === currentIndex) return true;

    return (
      keepNeighbours &&
      Math.abs(index - currentIndex) === 1 &&
      !failedIds.includes(photo.id)
    );
  });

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
