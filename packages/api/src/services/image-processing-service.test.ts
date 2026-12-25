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
});
