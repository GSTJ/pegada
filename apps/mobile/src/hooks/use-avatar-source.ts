import { useState } from "react";

type AvatarPhoto = {
  url: string;
  thumbnailUrl?: string | null;
  blurhash: string | null;
};

/**
 * What to hand an `Image` that draws a photo as an avatar: its small copy, or
 * the original when there is none (an older photo, or a server that predates
 * the copies) or when the copy does not load. A missing copy must never leave a
 * blur where the photo used to be.
 *
 * Only for boxes up to 80x100 points, which is what the copy is sized for.
 */
export const useAvatarSource = (photo: AvatarPhoto | undefined) => {
  const thumbnailUrl = photo?.thumbnailUrl ?? undefined;
  const [brokenUrl, setBrokenUrl] = useState<string>();

  return {
    source: {
      uri:
        thumbnailUrl && thumbnailUrl !== brokenUrl ? thumbnailUrl : photo?.url,
      blurhash: photo?.blurhash ?? undefined,
    },
    // Always the copy, even when it was the original that failed. Offline both
    // do, and blaming the last one tried would bounce between them forever.
    onError: () => setBrokenUrl(thumbnailUrl),
  };
};
