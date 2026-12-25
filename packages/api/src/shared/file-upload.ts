import {
  CopyObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { NodeHttpHandler } from "@smithy/node-http-handler";

import { config } from "../shared/config";
import { assertAllowedImageUrl } from "./image-url";

/**
 * How long object storage gets before a request is abandoned.
 *
 * The SDK's own defaults for both of these are 0, which means "wait forever",
 * and forever is what it does. Point AWS_S3_ENDPOINT at an address that
 * swallows packets without answering — `10.0.2.2:9002`, the Android
 * emulator's host alias, is the one that keeps happening, because it is the
 * value that makes the DEVICE's presigned PUT work — and `dog.create` copies
 * the object out of dogs-temporary/ and never returns. No error, no timeout,
 * nothing logged; the Create Profile button spins until the user kills the
 * app. It has been mistaken for an app blocker more than once
 * (.unistyles-migration/tour-android-main/MANIFEST.md, workaround 3).
 *
 * Anything upstream of this — a tRPC mutation, a queue handler — can report a
 * failure. It cannot report a hang.
 */
export const S3_REQUEST_TIMEOUTS = {
  /** TCP connect. A reachable bucket answers in tens of milliseconds. */
  connectionTimeout: 5_000,
  /** Idle time between bytes once connected. Covers a stalled body. */
  requestTimeout: 30_000,
} as const;

/** One handler per client: they own their own keep-alive agents. */
const timeoutHandler = () => new NodeHttpHandler({ ...S3_REQUEST_TIMEOUTS });

/**
 * Legacy S3 client (shipped app binaries upload here via `image.signedUrl`).
 * Must keep behaving exactly as before the R2 migration — see the AWS block
 * in config.ts.
 */
export const client = new S3Client({
  region: config.AWS_REGION,
  credentials: {
    accessKeyId: config.AWS_ACCESS_KEY_ID,
    secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
  },
  requestHandler: timeoutHandler(),
  // Dev/e2e: MinIO endpoint override. forcePathStyle because MinIO does
  // not serve virtual-hosted-style buckets (bucket.localhost:9002).
  ...(config.AWS_S3_ENDPOINT
    ? { endpoint: config.AWS_S3_ENDPOINT, forcePathStyle: true }
    : {}),
});

/**
 * New upload path: Cloudflare R2, served publicly via the bucket's custom
 * domain (PUBLIC_IMAGES_BASE_URL). Only active when fully configured —
 * otherwise `image.signedUpload` falls back to the legacy client above,
 * which keeps dev/e2e on MinIO with zero extra setup.
 */
export const r2UploadsEnabled = Boolean(
  config.R2_ENDPOINT &&
  config.R2_ACCESS_KEY_ID &&
  config.R2_SECRET_ACCESS_KEY &&
  config.PUBLIC_IMAGES_BASE_URL,
);

export const r2Client = r2UploadsEnabled
  ? new S3Client({
      // R2 convention: region is always "auto" (R2 ignores it, the SDK requires it).
      region: "auto",
      endpoint: config.R2_ENDPOINT,
      // R2 does not serve virtual-hosted-style buckets either.
      forcePathStyle: true,
      requestHandler: timeoutHandler(),
      credentials: {
        // Both are guaranteed by the r2UploadsEnabled gate above; the empty
        // fallbacks are only there to satisfy the optional types.
        accessKeyId: config.R2_ACCESS_KEY_ID ?? "",
        secretAccessKey: config.R2_SECRET_ACCESS_KEY ?? "",
      },
    })
  : undefined;

const encodeKey = (key: string) =>
  key.split("/").map(encodeURIComponent).join("/");

/** Build the public URL an R2 object key is served from. */
export const getPublicUrl = (key: string) =>
  `${config.PUBLIC_IMAGES_BASE_URL}/${encodeKey(key)}`;

/**
 * Build the URL a legacy S3/MinIO object key is served from. Mirrors what
 * `getSignedUpload` hands the client on that path: the endpoint override is
 * path-style (`<endpoint>/<bucket>/<key>`, MinIO in dev/e2e), plain AWS is
 * virtual-hosted (`<bucket>.s3.<region>.amazonaws.com/<key>`).
 */
export const getLegacyUrl = (key: string) => {
  const base = config.AWS_S3_ENDPOINT
    ? `${config.AWS_S3_ENDPOINT.replace(/\/+$/, "")}/${config.AWS_S3_BUCKET_NAME}`
    : `https://${config.AWS_S3_BUCKET_NAME}.s3.${config.AWS_REGION}.amazonaws.com`;

  return `${base}/${encodeKey(key)}`;
};

const hostOf = (url: string) => new URL(url).host;

/**
 * Whether an image URL points at R2 — either the public custom domain
 * (what new clients store in the DB) or the raw R2 S3 API endpoint.
 * Everything else (amazonaws.com, MinIO) belongs to the legacy S3 client.
 */
const isR2Url = (url: string) => {
  if (!r2UploadsEnabled) return false;
  const host = hostOf(url);
  return (
    host === hostOf(config.PUBLIC_IMAGES_BASE_URL as string) ||
    host === hostOf(config.R2_ENDPOINT as string)
  );
};

type Storage = {
  client: S3Client;
  bucket: string;
  isR2: boolean;
  /** Canonical public URL for a key in this storage. */
  urlForKey: (key: string) => string;
};

/**
 * Pick the storage (client + bucket) an image URL lives in, by host.
 *
 * Fails closed: the legacy S3 client used to be the fallback for every host
 * that wasn't R2, which meant a URL pointing anywhere at all still got
 * operated on. Only the configured storage origins get past this now.
 */
const storageForUrl = (url: string): Storage => {
  assertAllowedImageUrl(url);

  if (isR2Url(url)) {
    // Non-null: isR2Url only returns true when r2UploadsEnabled.
    return {
      client: r2Client as S3Client,
      bucket: config.R2_BUCKET_NAME,
      isR2: true,
      urlForKey: getPublicUrl,
    };
  }

  return {
    client,
    bucket: config.AWS_S3_BUCKET_NAME,
    isR2: false,
    urlForKey: getLegacyUrl,
  };
};

/**
 * Extract the object key from an object URL, host-agnostically.
 * Handles virtual-hosted AWS URLs (bucket.s3.region.amazonaws.com/<key>),
 * path-style endpoints (MinIO/R2 API: host/<bucket>/<key>), and the R2
 * custom domain (images.pegada.app/<key>, no bucket segment).
 */
const keyFromUrl = (url: string, bucket: string) => {
  const segments = new URL(url).pathname.split("/").filter(Boolean);
  const withoutBucket = segments[0] === bucket ? segments.slice(1) : segments;
  return decodeURIComponent(withoutBucket.join("/"));
};

/**
 * Where every fresh upload lands. Both upload routes (`image.signedUpload` and
 * the legacy `image.signedUrl`) presign exactly one key shape,
 * `dogs-temporary/<timestamp>`, so a freshly uploaded object is always here
 * and never anywhere else.
 */
export const TEMPORARY_UPLOAD_PREFIX = "dogs-temporary";

/**
 * The move acts on a key the caller names: the URL comes straight off the dog
 * create/update payload. An allowed origin only tells us the key is somewhere
 * in our storage, and the move is meant for one thing, a pending upload. So it
 * accepts a key directly under the temporary prefix, one segment, nothing else.
 */
const assertTemporaryUploadKey = (key: string) => {
  const [prefix, name, ...rest] = key.split("/");

  if (prefix !== TEMPORARY_UPLOAD_PREFIX || !name || rest.length > 0) {
    throw new Error("Image URL does not point at a temporary upload");
  }
};

/**
 * Where the small copy of a photo lives: right next to it, under a name worked
 * out from its own. Deleting a photo can then always delete the copy too, even
 * one whose URL never made it to the database.
 */
const thumbnailKeyFor = (key: string) => `${key}-thumbnail`;

/**
 * Delete only the small copy. Losing it is harmless, the app falls back to the
 * photo. Deleting an object that does not exist succeeds, so a photo without a
 * copy needs no check.
 */
export const deleteThumbnailFromS3 = async (url: string) => {
  const { client: storageClient, bucket } = storageForUrl(url);
  const key = keyFromUrl(url, bucket);

  await storageClient.send(
    new DeleteObjectCommand({ Bucket: bucket, Key: thumbnailKeyFor(key) }),
  );
};

/** Delete a photo everywhere it is stored. Rejects if anything is still there. */
export const deleteImageFromS3 = async (url: string) => {
  const { client: storageClient, bucket, isR2 } = storageForUrl(url);

  // Full key, folder prefix included — the old `.split("/").slice(-1)`
  // dropped the "dogs-temporary/" prefix and silently deleted nothing.
  const key = keyFromUrl(url, bucket);

  const deletions = [
    storageClient.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })),
  ];

  // Photos on S3 also have a copy on R2 under the same key. Pending uploads
  // never got one.
  if (!isR2 && r2Client && !key.startsWith(`${TEMPORARY_UPLOAD_PREFIX}/`)) {
    deletions.push(
      r2Client.send(
        new DeleteObjectCommand({ Bucket: config.R2_BUCKET_NAME, Key: key }),
      ),
    );
  }

  // Both are tried even if one fails, and any failure rejects so callers retry.
  const results = await Promise.allSettled(deletions);
  const failure = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (failure) throw failure.reason;

  // After the photo and never alongside it: `storeThumbnail` relies on it.
  await deleteThumbnailFromS3(url);
};

/**
 * How long storing a small copy may take. The image job has 120 seconds, and
 * being killed halfway means the whole job runs again.
 */
const STORE_THUMBNAIL_TIMEOUT_MS = 15_000;

/** S3 answers 403 instead of 404 to credentials that cannot list the bucket. */
const isMissingObjectError = (error: unknown) =>
  error instanceof S3ServiceException &&
  [403, 404].includes(error.$metadata.httpStatusCode ?? 0);

/**
 * Store the small copy of a photo next to it and return its public URL.
 *
 * The photo can be deleted while its copy is being made, and a copy written
 * after that would keep a deleted photo online. Deleting removes the photo
 * first and the copy second, so checking for the photo once the copy is written
 * covers both orders: either the photo is gone and the copy is removed here, or
 * it is still there and any deletion has yet to reach the copy.
 */
export const storeThumbnail = async (url: string, thumbnail: Buffer) => {
  const { client: storageClient, bucket, isR2, urlForKey } = storageForUrl(url);
  const key = keyFromUrl(url, bucket);
  const thumbnailKey = thumbnailKeyFor(key);
  const abortSignal = AbortSignal.timeout(STORE_THUMBNAIL_TIMEOUT_MS);

  await storageClient.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: thumbnailKey,
      Body: thumbnail,
      ContentType: "image/webp",
      // The SDK defaults to CRC32, which R2 does not document for this call.
      ChecksumAlgorithm: "SHA256",
      // Same rule as `moveImageToFolder`: ACLs only exist on the legacy path.
      ...(isR2 ? {} : { ACL: "public-read" as const }),
    }),
    { abortSignal },
  );

  try {
    await storageClient.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
      { abortSignal },
    );
  } catch (error) {
    // Only when the photo is known to be gone. After a mere network error the
    // row may already point at this copy, written by an earlier run.
    if (isMissingObjectError(error)) {
      await storageClient.send(
        new DeleteObjectCommand({ Bucket: bucket, Key: thumbnailKey }),
      );
    }
    throw error;
  }

  return urlForKey(thumbnailKey);
};

const planImageMove = (url: string, folder: string) => {
  const storage = storageForUrl(url);
  const oldKey = keyFromUrl(url, storage.bucket);

  assertTemporaryUploadKey(oldKey);

  const fileName = oldKey.split("/").at(-1) as string;
  const newKey = `${folder}/${fileName}`;

  return {
    ...storage,
    oldKey,
    newKey,
    publicUrl: storage.urlForKey(newKey),
  };
};

export const getMovedImageUrl = (url: string, folder: string) =>
  planImageMove(url, folder).publicUrl;

// Move image to another folder in S3, receives the url of the image and the new folder name and returns the new url
export const moveImageToFolder = async (url: string, folder: string) => {
  // Routed by URL host: images uploaded through the legacy path live on
  // S3/MinIO, images from the new path live on R2. Copies never cross
  // providers — temp and permanent folders are in the same bucket.
  const {
    client: storageClient,
    bucket,
    isR2,
    oldKey,
    newKey,
    publicUrl,
  } = planImageMove(url, folder);

  const command = new CopyObjectCommand({
    Bucket: bucket,
    CopySource: `${bucket}/${encodeURIComponent(oldKey)}`,
    Key: newKey,
    // Legacy S3 objects are public per-object; R2 has no ACL concept
    // (public access is via the bucket's custom domain), so the param is
    // only sent on the legacy path.
    ...(isR2 ? {} : { ACL: "public-read" as const }),
  });

  // Sequential on purpose: a failed copy rejects here and the original stays
  // put. Losing the object because only half the move ran is worse than the
  // move failing.
  await storageClient.send(command);

  // Not `deleteImageFromS3`: a pending upload has no small copy to go with it.
  await storageClient.send(
    new DeleteObjectCommand({ Bucket: bucket, Key: oldKey }),
  );

  // Rebuilt from the storage's own base URL rather than patched out of the
  // caller's string, so nothing about the incoming URL other than the file
  // name reaches the database.
  return publicUrl;
};
