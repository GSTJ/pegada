jest.mock("@aws-sdk/client-s3", () => {
  const send = jest.fn().mockResolvedValue({});

  return {
    ...jest.requireActual("@aws-sdk/client-s3"),
    send,
    S3Client: jest.fn(() => ({ send })),
    CopyObjectCommand: jest.fn((input: unknown) => ({ type: "copy", input })),
    DeleteObjectCommand: jest.fn((input: unknown) => ({
      type: "delete",
      input,
    })),
    PutObjectCommand: jest.fn((input: unknown) => ({ type: "put", input })),
    HeadObjectCommand: jest.fn((input: unknown) => ({ type: "head", input })),
  };
});

import {
  CopyObjectCommand,
  DeleteObjectCommand,
  NotFound,
  PutObjectCommand,
} from "@aws-sdk/client-s3";

import { config } from "./config";
import {
  deleteImageFromS3,
  moveImageToFolder,
  storeThumbnail,
} from "./file-upload";

const { send } = jest.requireMock("@aws-sdk/client-s3") as { send: jest.Mock };

/**
 * .env.test leaves R2 and AWS_S3_ENDPOINT unset, so the only allowed origin
 * is the legacy virtual-hosted bucket.
 */
const BUCKET_URL = `https://${config.AWS_S3_BUCKET_NAME}.s3.${config.AWS_REGION}.amazonaws.com`;

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
});

describe("moveImageToFolder", () => {
  it("copies the object and deletes the original", async () => {
    await moveImageToFolder(`${BUCKET_URL}/dogs-temporary/1712345678`, "dogs");

    expect(CopyObjectCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        Bucket: config.AWS_S3_BUCKET_NAME,
        CopySource: `${config.AWS_S3_BUCKET_NAME}/${encodeURIComponent("dogs-temporary/1712345678")}`,
        Key: "dogs/1712345678",
      }),
    );

    expect(DeleteObjectCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        Bucket: config.AWS_S3_BUCKET_NAME,
        Key: "dogs-temporary/1712345678",
      }),
    );
  });

  it("returns a URL rebuilt from the storage base", async () => {
    const url = await moveImageToFolder(
      `${BUCKET_URL}/dogs-temporary/1712345678`,
      "dogs",
    );

    expect(url).toBe(`${BUCKET_URL}/dogs/1712345678`);
  });

  it("refuses a URL on a host we do not serve images from", async () => {
    await expect(
      moveImageToFolder(
        "https://example.com/dogs-temporary/1712345678",
        "dogs",
      ),
    ).rejects.toThrow("configured storage origin");

    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a host that only contains the bucket host as a substring", async () => {
    await expect(
      moveImageToFolder(
        `https://${config.AWS_S3_BUCKET_NAME}.s3.${config.AWS_REGION}.amazonaws.com.example.com/dogs-temporary/1`,
        "dogs",
      ),
    ).rejects.toThrow("configured storage origin");

    expect(send).not.toHaveBeenCalled();
  });

  it("refuses loopback and link-local addresses", async () => {
    await expect(
      moveImageToFolder("http://127.0.0.1:9002/x/y", "dogs"),
    ).rejects.toThrow("configured storage origin");

    await expect(
      moveImageToFolder("http://169.254.169.254/latest/meta-data/", "dogs"),
    ).rejects.toThrow("configured storage origin");

    expect(send).not.toHaveBeenCalled();
  });

  /**
   * The URL comes off the dog payload, so the caller picks the key. Only a
   * pending upload is a valid thing to move.
   */
  it("refuses a key already under the permanent folder", async () => {
    await expect(
      moveImageToFolder(`${BUCKET_URL}/dogs/1712345678`, "dogs"),
    ).rejects.toThrow("temporary upload");

    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a key under any other prefix", async () => {
    await expect(
      moveImageToFolder(`${BUCKET_URL}/backups/1712345678`, "dogs"),
    ).rejects.toThrow("temporary upload");

    await expect(
      moveImageToFolder(`${BUCKET_URL}/1712345678`, "dogs"),
    ).rejects.toThrow("temporary upload");

    await expect(
      moveImageToFolder(
        `${BUCKET_URL}/dogs-temporary-other/1712345678`,
        "dogs",
      ),
    ).rejects.toThrow("temporary upload");

    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a key nested deeper than one segment under the temporary folder", async () => {
    await expect(
      moveImageToFolder(
        `${BUCKET_URL}/dogs-temporary/nested/1712345678`,
        "dogs",
      ),
    ).rejects.toThrow("temporary upload");

    expect(send).not.toHaveBeenCalled();
  });

  it("does not delete the original when the copy fails", async () => {
    send.mockRejectedValueOnce(new Error("copy blew up"));

    await expect(
      moveImageToFolder(`${BUCKET_URL}/dogs-temporary/1712345678`, "dogs"),
    ).rejects.toThrow("copy blew up");

    expect(CopyObjectCommand).toHaveBeenCalled();
    expect(DeleteObjectCommand).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });
});

/**
 * S3 photos were copied to R2 under the same key. Whether R2 is configured is
 * decided at import, so each case loads its own copy of the module.
 */
describe("deleteImageFromS3 with a second copy on R2", () => {
  const R2_ENV = {
    R2_ENDPOINT: "https://account.r2.test",
    R2_ACCESS_KEY_ID: "test-key",
    R2_SECRET_ACCESS_KEY: "test-secret",
    R2_BUCKET_NAME: "test-r2-bucket",
    PUBLIC_IMAGES_BASE_URL: "https://images.test",
  };
  const s3Object = (Key: string) => ({
    Bucket: config.AWS_S3_BUCKET_NAME,
    Key,
  });
  const r2Object = (Key: string) => ({ Bucket: R2_ENV.R2_BUCKET_NAME, Key });
  // oxlint-disable-next-line no-restricted-properties -- `config` reads it at import, so the test has to set it.
  const originalEnv = { ...process.env };

  afterEach(() => {
    // oxlint-disable-next-line no-restricted-properties -- `config` reads it at import, so the test has to set it.
    process.env = { ...originalEnv };
  });

  const deleted = () =>
    jest.mocked(DeleteObjectCommand).mock.calls.map(([input]) => input);

  const load = (env: Partial<typeof R2_ENV> = R2_ENV) => {
    // oxlint-disable-next-line no-restricted-properties -- `config` reads it at import, so the test has to set it.
    Object.assign(process.env, env);

    let remove!: typeof deleteImageFromS3;
    jest.isolateModules(() => {
      remove =
        jest.requireActual<typeof import("./file-upload")>(
          "./file-upload",
        ).deleteImageFromS3;
    });

    return remove;
  };

  it("removes an S3 photo from both", async () => {
    const remove = load();

    await remove(`${BUCKET_URL}/dogs/1712345678`);

    expect(deleted()).toEqual(
      expect.arrayContaining([
        s3Object("dogs/1712345678"),
        r2Object("dogs/1712345678"),
      ]),
    );
  });

  it("removes an R2 photo from R2 only", async () => {
    const remove = load();

    await remove(`${R2_ENV.PUBLIC_IMAGES_BASE_URL}/dogs/1712345678`);

    expect(deleted()).toContainEqual(r2Object("dogs/1712345678"));
    expect(deleted()).not.toContainEqual(s3Object(expect.any(String)));
  });

  it("removes only from S3 when R2 is not configured", async () => {
    const remove = load({});

    await remove(`${BUCKET_URL}/dogs/1712345678`);

    expect(deleted()).toContainEqual(s3Object("dogs/1712345678"));
    expect(deleted()).not.toContainEqual(r2Object(expect.any(String)));
  });

  it("leaves R2 alone for a pending upload, which never had a copy", async () => {
    const remove = load();

    await remove(`${BUCKET_URL}/dogs-temporary/1712345678`);

    expect(deleted()).toContainEqual(s3Object("dogs-temporary/1712345678"));
    expect(deleted()).not.toContainEqual(r2Object(expect.any(String)));
  });

  it.each(["S3", "R2"])(
    "still tries the other side and rejects when %s fails",
    async (side) => {
      const remove = load();
      // S3 is sent first, R2 second.
      if (side === "R2") send.mockResolvedValueOnce({});
      send.mockRejectedValueOnce(new Error(`${side} unavailable`));

      await expect(remove(`${BUCKET_URL}/dogs/1712345678`)).rejects.toThrow(
        `${side} unavailable`,
      );

      expect(deleted()).toEqual([
        s3Object("dogs/1712345678"),
        r2Object("dogs/1712345678"),
      ]);
    },
  );
});

describe("deleteImageFromS3", () => {
  it("deletes the full key, folder prefix included", async () => {
    await deleteImageFromS3(`${BUCKET_URL}/dogs/1712345678`);

    expect(DeleteObjectCommand).toHaveBeenCalledWith(
      expect.objectContaining({ Key: "dogs/1712345678" }),
    );
  });

  it("deletes the photo first and its small copy second", async () => {
    await deleteImageFromS3(`${BUCKET_URL}/dogs/1712345678`);

    expect(
      jest.mocked(DeleteObjectCommand).mock.calls.map(([{ Key }]) => Key),
    ).toEqual(["dogs/1712345678", "dogs/1712345678-thumbnail"]);
  });

  it("rejects when only the small copy is refused, so the caller can retry", async () => {
    send
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("storage unavailable"));

    await expect(
      deleteImageFromS3(`${BUCKET_URL}/dogs/1712345678`),
    ).rejects.toThrow("storage unavailable");
  });

  it("refuses a URL on a host we do not serve images from", async () => {
    await expect(
      deleteImageFromS3("https://example.com/dogs/1712345678"),
    ).rejects.toThrow("configured storage origin");

    expect(send).not.toHaveBeenCalled();
  });
});

describe("storeThumbnail", () => {
  const photoUrl = `${BUCKET_URL}/dogs/1712345678`;
  const photoKey = "dogs/1712345678";
  const thumbnailKey = "dogs/1712345678-thumbnail";
  const thumbnail = Buffer.from("small");

  const missing = new NotFound({
    message: "NotFound",
    $metadata: { httpStatusCode: 404 },
  });

  it("stores a public WebP next to the photo and returns its URL", async () => {
    await expect(storeThumbnail(photoUrl, thumbnail)).resolves.toBe(
      `${BUCKET_URL}/${thumbnailKey}`,
    );

    expect(PutObjectCommand).toHaveBeenCalledWith({
      Bucket: config.AWS_S3_BUCKET_NAME,
      Key: thumbnailKey,
      Body: thumbnail,
      ContentType: "image/webp",
      ChecksumAlgorithm: "SHA256",
      ACL: "public-read",
    });
  });

  it("refuses a URL on a host we do not serve images from", async () => {
    await expect(
      storeThumbnail("https://example.com/dogs/1712345678", thumbnail),
    ).rejects.toThrow("configured storage origin");

    expect(send).not.toHaveBeenCalled();
  });

  /**
   * Deleting takes two steps, the photo and then the copy. These are all the
   * ways those two can fall before, between and after writing the copy and
   * checking for the photo.
   */
  it.each([
    [2, 0],
    [1, 1],
    [1, 0],
    [0, 2],
    [0, 1],
    [0, 0],
  ])(
    "leaves nothing online when a deletion crosses it (%i steps before the write, %i before the check)",
    async (beforeWrite, beforeCheck) => {
      const bucket = new Set([photoKey]);
      const pendingDeletion = [photoKey, thumbnailKey];
      const runDeletion = (steps: number) => {
        for (const key of pendingDeletion.splice(0, steps)) bucket.delete(key);
      };

      send.mockImplementation(
        async ({ type, input }: { type: string; input: { Key: string } }) => {
          if (type === "put") {
            runDeletion(beforeWrite);
            bucket.add(input.Key);
          }
          if (type === "head") {
            runDeletion(beforeCheck);
            if (!bucket.has(input.Key)) throw missing;
          }
          if (type === "delete") bucket.delete(input.Key);
        },
      );

      await storeThumbnail(photoUrl, thumbnail).catch(() => undefined);
      runDeletion(2);

      expect(bucket).toEqual(new Set());
    },
  );

  it("fails for a photo that is gone, so no row ends up pointing at the copy", async () => {
    send.mockResolvedValueOnce({}).mockRejectedValueOnce(missing);

    await expect(storeThumbnail(photoUrl, thumbnail)).rejects.toBe(missing);
  });

  it("keeps the copy when the check itself failed, a row may already use it", async () => {
    send
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("socket hang up"));

    await expect(storeThumbnail(photoUrl, thumbnail)).rejects.toThrow(
      "socket hang up",
    );

    expect(DeleteObjectCommand).not.toHaveBeenCalled();
  });
});
