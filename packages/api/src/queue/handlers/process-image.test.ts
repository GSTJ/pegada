jest.mock("../../services/image-processing-service", () => ({
  ImageProcessingService: {
    moderateImage: jest
      .fn()
      .mockResolvedValue({ status: "APPROVED", result: null, mode: "off" }),
    createBlurhash: jest.fn().mockResolvedValue("blur"),
    createThumbnail: jest.fn(),
  },
}));

jest.mock("../../services/image-service", () => ({
  ImageService: {
    updateImage: jest.fn(),
    saveThumbnail: jest.fn(),
    getImageOwner: jest.fn().mockResolvedValue({
      dogId: "dog-id",
      dog: {
        name: "Rex",
        user: { id: "user-id", pushToken: "ExponentPushToken[abc]" },
      },
    }),
  },
}));

jest.mock("../../services/push-notification-service", () => ({
  PushNotificationService: {
    enqueuePushNotification: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("../../shared/analytics", () => ({ captureEvent: jest.fn() }));

jest.mock("../../errors/errors", () => ({ sendError: jest.fn() }));

import { ReadableStream } from "node:stream/web";

import { sendError } from "../../errors/errors";
import { ImageProcessingService } from "../../services/image-processing-service";
import { ImageService } from "../../services/image-service";
import { PushNotificationService } from "../../services/push-notification-service";
import { captureEvent } from "../../shared/analytics";
import { config } from "../../shared/config";
import {
  downloadImage,
  handleProcessImage,
  MAX_IMAGE_BYTES,
} from "./process-image";

const BUCKET_URL = `https://${config.AWS_S3_BUCKET_NAME}.s3.${config.AWS_REGION}.amazonaws.com`;

const fetchMock = jest.fn();

const moderateImage = jest.mocked(ImageProcessingService.moderateImage);
const updateImage = jest.mocked(ImageService.updateImage);
const createThumbnail = jest.mocked(ImageProcessingService.createThumbnail);
const saveThumbnail = jest.mocked(ImageService.saveThumbnail);
const enqueuePushNotification = jest.mocked(
  PushNotificationService.enqueuePushNotification,
);

const REJECTION = {
  verdict: "reject" as const,
  score: 0.93,
  reason: "gore",
  containsDog: false,
  model: "google/gemini-2.5-flash-lite",
  latencyMs: 512,
  costUsdEstimate: 0.000038,
  inputTokens: 300,
  outputTokens: 20,
};

beforeEach(() => {
  fetchMock.mockResolvedValue(new Response(new Uint8Array(8)));
  global.fetch = fetchMock as unknown as typeof fetch;
  updateImage.mockResolvedValue({ thumbnailUrl: null } as never);
  createThumbnail.mockResolvedValue(Buffer.from("small"));
  saveThumbnail.mockResolvedValue(undefined);
  moderateImage.mockResolvedValue({
    status: "APPROVED",
    result: null,
    mode: "off",
  });
  jest.mocked(ImageService.getImageOwner).mockResolvedValue({
    dogId: "dog-id",
    dog: {
      name: "Rex",
      user: { id: "user-id", pushToken: "ExponentPushToken[abc]" },
    },
  } as never);
});

describe("handleProcessImage", () => {
  it("downloads an image served from the configured bucket", async () => {
    await handleProcessImage({
      id: "image-id",
      url: `${BUCKET_URL}/dogs/1712345678`,
    });

    expect(fetchMock).toHaveBeenCalledWith(`${BUCKET_URL}/dogs/1712345678`, {
      redirect: "manual",
    });
    expect(ImageService.updateImage).toHaveBeenCalled();
  });

  it("does not fetch a URL on a host we do not serve images from", async () => {
    await expect(
      handleProcessImage({
        id: "image-id",
        url: "http://169.254.169.254/latest/meta-data/",
      }),
    ).rejects.toThrow("configured storage origin");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(ImageService.updateImage).not.toHaveBeenCalled();
  });

  it("rejects a declared image larger than the processing limit", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(new Uint8Array(0), {
        headers: { "content-length": String(MAX_IMAGE_BYTES + 1) },
      }),
    );

    await expect(downloadImage(`${BUCKET_URL}/dogs/large`)).rejects.toThrow(
      "10 MB processing limit",
    );
  });

  it("stops a chunked image once it crosses the processing limit", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_IMAGE_BYTES));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    const response = new Response(body as never);
    fetchMock.mockResolvedValueOnce(response);

    await expect(downloadImage(`${BUCKET_URL}/dogs/chunked`)).rejects.toThrow(
      "10 MB processing limit",
    );
  });

  it("rejects a redirect outside the configured storage origins", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      }),
    );

    await expect(downloadImage(`${BUCKET_URL}/dogs/redirect`)).rejects.toThrow(
      "configured storage origin",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("writes no verdict columns when no call was made", async () => {
    await handleProcessImage({ id: "image-id", url: `${BUCKET_URL}/dogs/1` });

    expect(updateImage.mock.calls[0]?.[0]).not.toHaveProperty(
      "moderationVerdict",
    );
    expect(captureEvent).not.toHaveBeenCalled();
    expect(enqueuePushNotification).not.toHaveBeenCalled();
  });

  it("records a shadow rejection, publishes the photo and pushes nobody", async () => {
    moderateImage.mockResolvedValue({
      status: "APPROVED",
      result: REJECTION,
      mode: "shadow",
    });

    await handleProcessImage({ id: "image-id", url: `${BUCKET_URL}/dogs/2` });

    expect(updateImage).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "APPROVED",
        moderationVerdict: "reject",
        moderationScore: 0.93,
        moderationReason: "gore",
        moderationModel: "google/gemini-2.5-flash-lite",
        moderatedAt: expect.any(Date),
      }),
    );
    expect(captureEvent).toHaveBeenCalledWith(
      "user-id",
      "Image Moderation Result",
      expect.objectContaining({
        verdict: "reject",
        mode: "shadow",
        model: "google/gemini-2.5-flash-lite",
        latency_ms: 512,
        cost_usd_estimate: 0.000038,
        reason: "gore",
        contains_dog: false,
        image_id: "image-id",
        dog_id: "dog-id",
      }),
    );
    expect(enqueuePushNotification).not.toHaveBeenCalled();
  });

  it("holds the photo back in enforce and tells the owner", async () => {
    moderateImage.mockResolvedValue({
      status: "REJECTED",
      result: REJECTION,
      mode: "enforce",
    });

    await handleProcessImage({ id: "image-id", url: `${BUCKET_URL}/dogs/3` });

    expect(updateImage).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "REJECTED",
        moderationVerdict: "reject",
      }),
    );
    // A rejected image is never shown, so nothing pays to blur it.
    expect(ImageProcessingService.createBlurhash).not.toHaveBeenCalled();
    expect(enqueuePushNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "ExponentPushToken[abc]",
        userId: "user-id",
        pushKind: "photo_rejected",
        data: { url: "profile" },
      }),
    );
    const [push] = enqueuePushNotification.mock.calls[0] ?? [];
    expect(push?.title).toContain("Rex");
    expect(push?.body).toBeTruthy();
  });

  describe("the rejection push language", () => {
    const rejectWith = async (user: Record<string, unknown>) => {
      jest.mocked(ImageService.getImageOwner).mockResolvedValue({
        dogId: "dog-id",
        dog: {
          name: "Rex",
          user: { id: "user-id", pushToken: "ExponentPushToken[abc]", ...user },
        },
      } as never);
      moderateImage.mockResolvedValue({
        status: "REJECTED",
        result: REJECTION,
        mode: "enforce",
      });

      await handleProcessImage({ id: "image-id", url: `${BUCKET_URL}/dogs/3` });

      return enqueuePushNotification.mock.calls[0]?.[0];
    };

    it("is English for an owner who synced en-US", async () => {
      const push = await rejectWith({ language: "en-US", country: "Brasil" });

      expect(push?.title).toBe("A photo of Rex was not approved");
    });

    it("is pt-BR for an owner who synced pt-BR", async () => {
      const push = await rejectWith({ language: "pt-BR" });

      expect(push?.title).toBe("Uma foto de Rex não foi aprovada");
    });

    it("is pt-BR for a Brazilian owner with no language yet", async () => {
      const push = await rejectWith({ language: null, country: "Brasil" });

      expect(push?.title).toBe("Uma foto de Rex não foi aprovada");
    });

    it("is pt-BR when there is neither a language nor a country", async () => {
      const push = await rejectWith({ language: null, country: null });

      expect(push?.title).toBe("Uma foto de Rex não foi aprovada");
    });
  });

  it.each(["shadow", "enforce"])(
    "publishes the photo and counts the failure when moderation errors in %s",
    async (mode) => {
      moderateImage.mockResolvedValue({
        status: "APPROVED",
        result: { ...REJECTION, verdict: "error", reason: "provider_error" },
        mode: mode as "shadow" | "enforce",
      });

      await expect(
        handleProcessImage({ id: "image-id", url: `${BUCKET_URL}/dogs/6` }),
      ).resolves.toBeDefined();

      expect(updateImage).toHaveBeenCalledWith(
        expect.objectContaining({ status: "APPROVED" }),
      );
      // Without this the failure is invisible and a broken provider looks the
      // same as a quiet week.
      expect(captureEvent).toHaveBeenCalledWith(
        "user-id",
        "Image Moderation Result",
        expect.objectContaining({
          verdict: "error",
          reason: "provider_error",
          mode,
        }),
      );
      expect(enqueuePushNotification).not.toHaveBeenCalled();
    },
  );

  it("skips the push when the owner has no device to send it to", async () => {
    moderateImage.mockResolvedValue({
      status: "REJECTED",
      result: REJECTION,
      mode: "enforce",
    });
    jest.mocked(ImageService.getImageOwner).mockResolvedValue({
      dogId: "dog-id",
      dog: { name: "Rex", user: { id: "user-id", pushToken: null } },
    } as never);

    await handleProcessImage({ id: "image-id", url: `${BUCKET_URL}/dogs/4` });

    expect(captureEvent).toHaveBeenCalled();
    expect(enqueuePushNotification).not.toHaveBeenCalled();
  });

  it("still saves the image when the owner lookup fails", async () => {
    moderateImage.mockResolvedValue({
      status: "APPROVED",
      result: { ...REJECTION, verdict: "error", reason: "provider_error" },
      mode: "enforce",
    });
    jest
      .mocked(ImageService.getImageOwner)
      .mockRejectedValue(new Error("database is away"));

    await expect(
      handleProcessImage({ id: "image-id", url: `${BUCKET_URL}/dogs/5` }),
    ).resolves.toBeDefined();

    expect(updateImage).toHaveBeenCalled();
  });

  describe("the small copy", () => {
    const image = { id: "image-id", url: `${BUCKET_URL}/dogs/7` };

    it("is made only once the photo is published", async () => {
      await handleProcessImage(image);

      expect(saveThumbnail).toHaveBeenCalledWith({
        ...image,
        thumbnail: Buffer.from("small"),
      });
      expect(createThumbnail.mock.invocationCallOrder[0]).toBeGreaterThan(
        updateImage.mock.invocationCallOrder[0]!,
      );
    });

    it.each([
      ["the resize", createThumbnail],
      ["the storage", saveThumbnail],
    ])("does not fail the job when %s does", async (_name, step) => {
      step.mockRejectedValue(new Error("no copy today"));

      await expect(handleProcessImage(image)).resolves.toBeDefined();

      expect(updateImage).toHaveBeenCalledWith(
        expect.objectContaining({ status: "APPROVED", blurhash: "blur" }),
      );
      expect(sendError).toHaveBeenCalledWith(expect.any(Error), {
        image_id: "image-id",
      });
    });

    it("is not made for a rejected photo", async () => {
      moderateImage.mockResolvedValue({
        status: "REJECTED",
        result: REJECTION,
        mode: "enforce",
      });

      await handleProcessImage(image);

      expect(createThumbnail).not.toHaveBeenCalled();
      expect(saveThumbnail).not.toHaveBeenCalled();
    });

    it("is left alone when the job is delivered twice", async () => {
      updateImage.mockResolvedValue({
        thumbnailUrl: `${image.url}-thumbnail`,
      } as never);

      await handleProcessImage(image);

      expect(saveThumbnail).not.toHaveBeenCalled();
    });
  });

  it("follows a redirect that stays on the configured storage origin", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "/dogs/redirected" },
        }),
      )
      .mockResolvedValueOnce(new Response(new Uint8Array(8)));

    const body = await downloadImage(`${BUCKET_URL}/dogs/original`);
    expect(body.byteLength).toBe(8);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `${BUCKET_URL}/dogs/redirected`,
      { redirect: "manual" },
    );
  });
});
