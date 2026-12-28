/**
 * The gate in front of the provider. The mode is the whole gate: it decides
 * whether a photo costs anything and it is the only thing allowed to reject,
 * so these are the cases that decide whether a rollout is reversible.
 */
const config = {
  IMAGE_MODERATION_MODE: "off" as string,
  IMAGE_MODERATION_MODEL: "google/gemini-3.5-flash-lite",
};

jest.mock("../shared/config", () => ({
  config,
  isMagicEmail: () => false,
}));

const sendError = jest.fn();
jest.mock("../errors/errors", () => ({
  sendError: (...args: unknown[]) => sendError(...args),
  logDebug: () => undefined,
  errorDebug: () => undefined,
}));

const isFeatureEnabled = jest.fn();
jest.mock("./flag-service", () => ({
  FEATURES: {
    IMAGE_BLURHASH: "image_blurhash",
  },
  FlagService: {
    isFeatureEnabled: (...args: unknown[]) => isFeatureEnabled(...args),
  },
}));

const moderate = jest.fn();
jest.mock("./image-moderation-service", () => ({
  ImageModerationService: {
    moderate: (...args: unknown[]) => moderate(...args),
  },
}));

const getStoredModerationVerdict = jest.fn();
jest.mock("./image-service", () => ({
  ImageService: {
    getStoredModerationVerdict: (...args: unknown[]) =>
      getStoredModerationVerdict(...args),
  },
}));

import sharp from "sharp";

import { ImageProcessingService } from "./image-processing-service";

const arrayBuffer = new ArrayBuffer(8);
const imageId = "image-id";

const verdict = (value: "approve" | "error" | "reject") => ({
  verdict: value,
  score: value === "reject" ? 0.9 : 0.01,
  reason: value === "reject" ? "gore" : "none",
  containsDog: true,
  model: "google/gemini-3.5-flash-lite",
  latencyMs: 420,
  costUsdEstimate: 0.00004,
  inputTokens: 300,
  outputTokens: 20,
});

beforeEach(() => {
  sendError.mockClear();
  isFeatureEnabled.mockResolvedValue(true);
  moderate.mockResolvedValue(verdict("approve"));
  getStoredModerationVerdict.mockResolvedValue({ moderationVerdict: null });
});

describe("ImageProcessingService.moderateImage", () => {
  it("calls nobody while the mode is off", async () => {
    config.IMAGE_MODERATION_MODE = "off";

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    expect(outcome).toEqual({ status: "APPROVED", result: null, mode: "off" });
    expect(moderate).not.toHaveBeenCalled();
  });

  it("moderates on the mode alone, with no flag left to consult", async () => {
    config.IMAGE_MODERATION_MODE = "shadow";
    isFeatureEnabled.mockResolvedValue(false);

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    // A disabled flag used to swallow every call here, which is why shadow ran
    // in production for a week without producing a single verdict.
    expect(isFeatureEnabled).not.toHaveBeenCalled();
    expect(moderate).toHaveBeenCalledWith(arrayBuffer);
    expect(outcome.result?.verdict).toBe("approve");
  });

  it("records an approval in shadow without touching the status", async () => {
    config.IMAGE_MODERATION_MODE = "shadow";

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    expect(outcome.status).toBe("APPROVED");
    // A non null result is what makes the handler emit the verdict event, so
    // shadow reports as loudly as enforce does.
    expect(outcome.result).toMatchObject({ verdict: "approve" });
    expect(outcome.mode).toBe("shadow");
  });

  it("keeps a rejection out of the status in shadow, but keeps the verdict", async () => {
    config.IMAGE_MODERATION_MODE = "shadow";
    moderate.mockResolvedValue(verdict("reject"));

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    expect(outcome.status).toBe("APPROVED");
    expect(outcome.result).toMatchObject({ verdict: "reject", reason: "gore" });
    expect(outcome.mode).toBe("shadow");
  });

  it("rejects in enforce, which is the only mode that can", async () => {
    config.IMAGE_MODERATION_MODE = "enforce";
    moderate.mockResolvedValue(verdict("reject"));

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    expect(outcome.status).toBe("REJECTED");
    expect(outcome.result?.verdict).toBe("reject");
  });

  // Every way the provider can let us down arrives here as the same `error`
  // verdict, so the property worth pinning is that none of them, in either
  // mode that calls anyone, can hold a photo back.
  it.each(["shadow", "enforce"])(
    "publishes the photo on a provider failure in %s",
    async (mode) => {
      config.IMAGE_MODERATION_MODE = mode;
      moderate.mockResolvedValue({
        ...verdict("error"),
        reason: "provider_error",
      });

      const outcome = await ImageProcessingService.moderateImage({
        arrayBuffer,
        imageId,
      });

      expect(outcome.status).toBe("APPROVED");
      // The failure still travels back as a result, which is what puts it in
      // the readout rather than leaving the week looking quiet.
      expect(outcome.result).toMatchObject({
        verdict: "error",
        reason: "provider_error",
      });
      expect(outcome.mode).toBe(mode);
    },
  );

  it.each(["shadow", "enforce"])(
    "publishes the photo when the call itself blows up in %s",
    async (mode) => {
      config.IMAGE_MODERATION_MODE = mode;
      moderate.mockRejectedValue(new Error("socket hang up"));

      const outcome = await ImageProcessingService.moderateImage({
        arrayBuffer,
        imageId,
      });

      expect(outcome.status).toBe("APPROVED");
      expect(outcome.result).toMatchObject({
        verdict: "error",
        reason: "unexpected_error",
      });
      expect(sendError).toHaveBeenCalled();
    },
  );

  it("publishes the photo when the stored verdict lookup fails", async () => {
    config.IMAGE_MODERATION_MODE = "enforce";
    getStoredModerationVerdict.mockRejectedValue(new Error("database is away"));

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    expect(outcome.status).toBe("APPROVED");
    expect(outcome.result?.verdict).toBe("error");
    expect(moderate).not.toHaveBeenCalled();
  });

  it("publishes an approval in enforce", async () => {
    config.IMAGE_MODERATION_MODE = "enforce";

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    expect(outcome.status).toBe("APPROVED");
    expect(moderate).toHaveBeenCalledWith(arrayBuffer);
  });

  it("reuses a verdict the row already carries instead of paying twice", async () => {
    config.IMAGE_MODERATION_MODE = "enforce";
    getStoredModerationVerdict.mockResolvedValue({
      moderationVerdict: "reject",
    });

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    // The status still comes out REJECTED, so a redelivered job cannot quietly
    // republish a photo that was already held back.
    expect(outcome.status).toBe("REJECTED");
    // Null keeps the caller from rewriting the columns, recounting the event or
    // sending the owner a second push.
    expect(outcome.result).toBeNull();
    expect(moderate).not.toHaveBeenCalled();
  });

  it("asks again when the row only carries a failure from an earlier run", async () => {
    config.IMAGE_MODERATION_MODE = "enforce";
    getStoredModerationVerdict.mockResolvedValue({
      moderationVerdict: "error",
    });

    const outcome = await ImageProcessingService.moderateImage({
      arrayBuffer,
      imageId,
    });

    // Nobody was billed for the failed run, so there is nothing to save by
    // reusing it, and reusing it would leave the photo unchecked forever.
    expect(moderate).toHaveBeenCalledWith(arrayBuffer);
    expect(outcome.result?.verdict).toBe("approve");
  });

  it("does not look up a stored verdict when it would not call anyone", async () => {
    config.IMAGE_MODERATION_MODE = "off";

    await ImageProcessingService.moderateImage({ arrayBuffer, imageId });

    expect(getStoredModerationVerdict).not.toHaveBeenCalled();
  });
});

describe("ImageProcessingService.createThumbnail", () => {
  /** Noise, because a flat colour is lighter than any copy of it. */
  const photo = async (width: number, height: number, orientation?: number) => {
    const image = sharp({
      create: {
        width,
        height,
        channels: 3,
        background: "#888",
        noise: { type: "gaussian", mean: 128, sigma: 30 },
      },
    });
    const file = await (
      orientation ? image.withMetadata({ orientation }) : image
    )
      .jpeg()
      .toBuffer();

    return new Uint8Array(file).buffer;
  };

  const sizeOf = async (arrayBuffer: ArrayBuffer) => {
    const thumbnail = await ImageProcessingService.createThumbnail({
      arrayBuffer,
    });
    const { format, width, height } = await sharp(thumbnail!).metadata();

    return { format, width, height };
  };

  it.each([
    ["the 9:16 crop the app uploads", 1080, 1920, 240],
    ["a square photo, which round avatars show whole", 1080, 1080, 300],
    ["a photo between the two", 972, 1080, 270],
    ["a landscape photo", 1920, 1080, 300],
  ])(
    "makes a 300 pixel tall WebP of %s",
    async (_name, width, height, expected) => {
      await expect(sizeOf(await photo(width, height))).resolves.toEqual({
        format: "webp",
        width: expected,
        height: 300,
      });
    },
  );

  it("turns a photo upright before measuring it", async () => {
    // Stored lying down, with an EXIF tag that says to rotate it.
    await expect(sizeOf(await photo(1920, 1080, 6))).resolves.toMatchObject({
      width: 240,
      height: 300,
    });
  });

  it("makes no copy of a photo that is already as light as one", async () => {
    const flat = await sharp({
      create: { width: 60, height: 60, channels: 3, background: "#888" },
    })
      .webp({ quality: 1 })
      .toBuffer();

    await expect(
      ImageProcessingService.createThumbnail({
        arrayBuffer: new Uint8Array(flat).buffer,
      }),
    ).resolves.toBeNull();
  });
});
