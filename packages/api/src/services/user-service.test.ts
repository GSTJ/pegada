import prisma from "@pegada/database";
import { Language } from "@pegada/shared/i18n/types/types";

import { config } from "../shared/config";
import { deleteImageFromS3 } from "../shared/file-upload";
import { UserService } from "./user-service";

/**
 * The mock refuses foreign origins, because the real function does.
 *
 * `deleteImageFromS3` opens with `storageForUrl`, which opens with
 * `assertAllowedImageUrl` — a URL outside the configured storage origins never
 * reaches the S3 client, it throws. A bare `jest.fn()` returning undefined for
 * every input is what let an account become permanently undeletable without a
 * single red test: the suite's own fixture pointed at `https://images.test`,
 * an origin this service is not configured for, and the mock happily accepted
 * it.
 */
jest.mock("../shared/file-upload", () => {
  const { isAllowedImageUrl } = jest.requireActual<
    typeof import("../shared/image-url")
  >("../shared/image-url");

  return {
    deleteImageFromS3: jest.fn(async (url: string) => {
      if (!isAllowedImageUrl(url)) {
        throw new Error(
          "Image URL does not point at a configured storage origin",
        );
      }
    }),
  };
});

const deleteStoredImage = jest.mocked(deleteImageFromS3);

/** The legacy virtual-hosted S3 origin remains allowed in the test config. */
const BUCKET_URL = `https://${config.AWS_S3_BUCKET_NAME}.s3.${config.AWS_REGION}.amazonaws.com`;
const STORED_PHOTO = `${BUCKET_URL}/dogs/luna.webp`;

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.uploadGrant.deleteMany();
  await prisma.message.deleteMany();
  await prisma.match.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.image.deleteMany();
  await prisma.dog.deleteMany();
  await prisma.user.deleteMany();
});

const seedAccount = async (url = STORED_PHOTO) =>
  prisma.user.create({
    data: {
      email: "delete-storage-test@pegada.app",
      dogs: {
        create: {
          name: "Luna",
          gender: "FEMALE",
          images: { create: { url, position: 0 } },
        },
      },
    },
  });

test("removes stored photos before deleting an account", async () => {
  const user = await seedAccount();

  await UserService.deleteAccount(user.id);

  expect(deleteStoredImage).toHaveBeenCalledWith(STORED_PHOTO);
  await expect(
    prisma.user.findUnique({ where: { id: user.id } }),
  ).resolves.toBeNull();
});

test("removes outstanding upload objects and grants with the account", async () => {
  const user = await seedAccount();
  const temporaryUrl = `${BUCKET_URL}/dogs-temporary/pending.webp`;
  const permanentUrl = `${BUCKET_URL}/dogs/orphaned.webp`;
  await prisma.uploadGrant.create({
    data: {
      userId: user.id,
      temporaryUrl,
      permanentUrl,
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: new Date(),
    },
  });

  await UserService.deleteAccount(user.id);

  expect(deleteStoredImage).toHaveBeenCalledWith(temporaryUrl);
  expect(deleteStoredImage).toHaveBeenCalledWith(permanentUrl);
  await expect(
    prisma.uploadGrant.count({ where: { userId: user.id } }),
  ).resolves.toBe(0);
});

test("keeps the account when a stored photo cannot be removed", async () => {
  const user = await seedAccount();
  deleteStoredImage.mockRejectedValueOnce(new Error("storage unavailable"));

  await expect(UserService.deleteAccount(user.id)).rejects.toThrow(
    "storage unavailable",
  );
  await expect(
    prisma.user.findUnique({ where: { id: user.id } }),
  ).resolves.toMatchObject({ id: user.id });
});

/**
 * Guideline 5.1.1(v) says an account created in the app has to be deletable in
 * the app. A photo uploaded before the current storage origins were configured
 * — a retired bucket, a seeded fixture, anything from before the R2 move —
 * has nothing of ours behind it, and asking the storage layer to route it
 * throws. Letting that reject the whole operation does not protect the photo;
 * it makes the account permanently undeletable, which is the one outcome the
 * guideline forbids.
 *
 * `DogService.updateDog` already filters its deletions this way, with the same
 * reasoning written next to it. This is the path that was missed.
 */
test("deletes the account even when a photo is on a retired storage origin", async () => {
  const user = await seedAccount("https://placedog.net/640/480?id=42");

  await UserService.deleteAccount(user.id);

  expect(deleteStoredImage).not.toHaveBeenCalled();
  await expect(
    prisma.user.findUnique({ where: { id: user.id } }),
  ).resolves.toBeNull();
  await expect(prisma.image.count()).resolves.toBe(0);
  await expect(prisma.dog.count()).resolves.toBe(0);
});

/**
 * The empty-deck opt-in is an interest signal, and the question it answers is
 * "when did this user first ask", not "when did they last tap". Overwriting
 * the timestamp on a second tap would make every requester look like they
 * asked today and would move the cohort every time someone reopened the
 * screen.
 */
test("keeps the first new dogs alert request when the user asks twice", async () => {
  const user = await prisma.user.create({
    data: { email: "new-dogs-alert@pegada.app" },
  });

  await expect(UserService.requestNewDogsAlert(user.id)).resolves.toEqual({
    alreadyRequested: false,
  });
  const first = await prisma.user.findUnique({ where: { id: user.id } });

  await expect(UserService.requestNewDogsAlert(user.id)).resolves.toEqual({
    alreadyRequested: true,
  });
  await expect(
    prisma.user.findUnique({ where: { id: user.id } }),
  ).resolves.toMatchObject({
    newDogsAlertRequestedAt: first?.newDogsAlertRequestedAt,
  });
});

/**
 * The app asks the server whether the opt-in already happened, because local
 * storage does not survive a reinstall and the button would otherwise be
 * offered again to someone who already took it. The response stays a closed
 * shape: everything else on the user row is private.
 */
test("reports the new dogs alert opt-in and nothing else about the user", async () => {
  const user = await prisma.user.create({
    data: {
      email: "my-flags@pegada.app",
      code: "654321",
      pushToken: "ExponentPushToken[my-flags]",
    },
  });

  await expect(UserService.getMyFlags(user.id)).resolves.toEqual({
    newDogsAlertRequestedAt: null,
  });

  await UserService.requestNewDogsAlert(user.id);
  const stored = await prisma.user.findUnique({ where: { id: user.id } });

  await expect(UserService.getMyFlags(user.id)).resolves.toEqual({
    newDogsAlertRequestedAt: stored?.newDogsAlertRequestedAt,
  });
});

describe("UserService.setLanguage", () => {
  const seedUser = (language: string | null) =>
    prisma.user.create({
      data: { email: "set-language-test@pegada.app", language },
    });

  it("stores the language of a user that had none", async () => {
    const user = await seedUser(null);

    const result = await UserService.setLanguage(user.id, Language.EnUs);

    expect(result).toEqual({ language: Language.EnUs, changed: true });
    const stored = await prisma.user.findUnique({ where: { id: user.id } });
    expect(stored?.language).toBe(Language.EnUs);
  });

  it("replaces a different language", async () => {
    const user = await seedUser(Language.PtBr);

    const result = await UserService.setLanguage(user.id, Language.EnUs);

    expect(result.changed).toBe(true);
    const stored = await prisma.user.findUnique({ where: { id: user.id } });
    expect(stored?.language).toBe(Language.EnUs);
  });

  it("is a no-op when the language is unchanged", async () => {
    const user = await seedUser(Language.PtBr);

    const result = await UserService.setLanguage(user.id, Language.PtBr);

    expect(result).toEqual({ language: Language.PtBr, changed: false });
    const stored = await prisma.user.findUnique({ where: { id: user.id } });
    expect(stored?.updatedAt).toEqual(user.updatedAt);
  });
});
