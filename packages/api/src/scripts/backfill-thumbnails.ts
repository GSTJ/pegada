import prisma from "@pegada/database";
import { IMAGE_STATUS } from "@pegada/shared/schemas/dog-schema";

import { downloadImage } from "../queue/handlers/process-image";
import { ImageProcessingService } from "../services/image-processing-service";
import { ImageService } from "../services/image-service";
import { isAllowedImageUrl } from "../shared/image-url";

/**
 * Makes the small avatar copy for photos uploaded before the image job did.
 * Nothing runs this on its own. By hand, with the environment of the database
 * and the storage it should work on:
 *
 *   pnpm api images:backfill-thumbnails                          # dry run
 *   pnpm api images:backfill-thumbnails --apply --limit 100      # try a few
 *   pnpm api images:backfill-thumbnails --apply                  # the rest
 *   pnpm api images:backfill-thumbnails --apply --concurrency 8  # default 4
 *
 * The dry run downloads and resizes, so its byte counts are real, and writes
 * nothing. Safe to stop and start again at any point: a photo is done once its
 * row has a `thumbnailUrl`, and only photos without one are picked up. A photo
 * that fails is reported, left as it was and tried again on the next run.
 */

const PAGE_SIZE = 100;
const DEFAULT_CONCURRENCY = 4;

const readCount = (flag: string, fallback: number) => {
  const index = process.argv.indexOf(`--${flag}`);
  if (index === -1) return fallback;

  const value = Number(process.argv[index + 1]);
  if (!Number.isInteger(value) || value < 1) {
    throw new TypeError(`--${flag} needs a whole number above zero`);
  }

  return value;
};

type Photo = { id: string; url: string };

/** Photos without a copy, by id, a page at a time. Never the same one twice. */
async function* pendingPhotos(
  limit: number,
): AsyncGenerator<Photo, void, undefined> {
  let lastId = "";

  for (let left = limit; left > 0;) {
    // oxlint-disable-next-line no-await-in-loop -- Each page starts where the last one ended.
    const page = await prisma.image.findMany({
      where: {
        id: { gt: lastId },
        thumbnailUrl: null,
        status: IMAGE_STATUS.APPROVED,
      },
      orderBy: { id: "asc" },
      take: Math.min(PAGE_SIZE, left),
      select: { id: true, url: true },
    });

    const last = page.at(-1);
    if (!last) return;

    yield* page;
    lastId = last.id;
    left -= page.length;
  }
}

const backfill = async () => {
  const apply = process.argv.includes("--apply");
  const concurrency = readCount("concurrency", DEFAULT_CONCURRENCY);
  const photos = pendingPhotos(readCount("limit", Number.MAX_SAFE_INTEGER));

  const totals = {
    done: 0,
    alreadySmall: 0,
    foreignOrigin: 0,
    failed: 0,
    originalBytes: 0,
    thumbnailBytes: 0,
  };

  const processPhoto = async ({ id, url }: Photo) => {
    // A retired bucket or a seeded fixture: nothing of ours to resize.
    if (!isAllowedImageUrl(url)) {
      totals.foreignOrigin += 1;
      return;
    }

    try {
      const arrayBuffer = await downloadImage(url);
      const thumbnail = await ImageProcessingService.createThumbnail({
        arrayBuffer,
      });

      if (!thumbnail) {
        totals.alreadySmall += 1;
        return;
      }

      if (apply) await ImageService.saveThumbnail({ id, url, thumbnail });

      totals.done += 1;
      totals.originalBytes += arrayBuffer.byteLength;
      totals.thumbnailBytes += thumbnail.byteLength;
    } catch (error) {
      totals.failed += 1;
      console.error(`${id} failed: ${String(error)}`);
    }
  };

  // Every worker pulls from the same generator, which hands out one photo at a
  // time, so there are never more than `concurrency` photos in memory.
  const work = async () => {
    for await (const photo of photos) await processPhoto(photo);
  };
  await Promise.all(Array.from({ length: concurrency }, work));

  console.log(JSON.stringify({ apply, ...totals }, null, 2));
};

const main = async () => {
  try {
    await backfill();
  } finally {
    await prisma.$disconnect();
  }
};

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
