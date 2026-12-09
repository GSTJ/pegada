import { Image } from "expo-image";

import { DEFAULT_CACHE_POLICY } from "@/components/image-props";

/** The photo URLs of a card, in order, without the empty and repeated ones. */
export const getPhotoUrls = (
  images: readonly { url?: string | null }[] | undefined,
): string[] => {
  const urls = (images ?? []).flatMap((image) =>
    image.url ? [image.url] : [],
  );

  return [...new Set(urls)];
};

/**
 * Warms the cache for every photo of a card, so tapping to its second photo
 * shows the picture instead of the blurhash. Uses the same cache policy the
 * card's own `Image` reads with, which is what makes the prefetch a hit.
 *
 * Best effort: a failed prefetch only means the photo loads when it is asked
 * for, as it did before.
 */
export const prefetchPhotos = (urls: string[]) => {
  if (urls.length === 0) return Promise.resolve(false);

  return Image.prefetch(urls, DEFAULT_CACHE_POLICY).catch(() => false);
};
