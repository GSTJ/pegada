const mockPrefetch = jest.fn((_urls: string[], _policy: string) =>
  Promise.resolve(true),
);

jest.mock<Record<string, unknown>>("expo-image", () => ({
  Image: {
    prefetch: (urls: string[], policy: string) => mockPrefetch(urls, policy),
  },
}));

import { getPhotoUrls, prefetchPhotos } from "./prefetch-photos";

beforeEach(() => {
  mockPrefetch.mockClear();
  mockPrefetch.mockResolvedValue(true);
});

describe("getPhotoUrls", () => {
  it("keeps every photo, in order", () => {
    expect(
      getPhotoUrls([{ url: "https://a/1" }, { url: "https://a/2" }]),
    ).toStrictEqual(["https://a/1", "https://a/2"]);
  });

  it("drops empty and repeated urls", () => {
    expect(
      getPhotoUrls([
        { url: "https://a/1" },
        { url: "" },
        { url: null },
        {},
        { url: "https://a/1" },
      ]),
    ).toStrictEqual(["https://a/1"]);
  });

  it("copes with a card that has no images", () => {
    expect(getPhotoUrls(undefined)).toStrictEqual([]);
  });
});

describe("prefetchPhotos", () => {
  it("prefetches all the photos with the memory-disk policy the card reads with", async () => {
    await prefetchPhotos(["https://a/1", "https://a/2"]);

    expect(mockPrefetch).toHaveBeenCalledWith(
      ["https://a/1", "https://a/2"],
      "memory-disk",
    );
  });

  it("does nothing for a card without photos", async () => {
    await expect(prefetchPhotos([])).resolves.toBe(false);

    expect(mockPrefetch).not.toHaveBeenCalled();
  });

  it("never rejects when a prefetch fails", async () => {
    mockPrefetch.mockRejectedValue(new Error("offline"));

    await expect(prefetchPhotos(["https://a/1"])).resolves.toBe(false);
  });
});
