const mockPrefetch = jest.fn((_urls: string[], _policy: string) =>
  Promise.resolve(true),
);

jest.mock<Record<string, unknown>>("expo-image", () => ({
  Image: {
    prefetch: (urls: string[], policy: string) => mockPrefetch(urls, policy),
  },
}));

import {
  getMountedPhotos,
  getNextPhotoUrl,
  getPrefetchUrls,
  prefetchPhotos,
} from "./prefetch-photos";

beforeEach(() => {
  mockPrefetch.mockClear();
  mockPrefetch.mockResolvedValue(true);
});

describe("getMountedPhotos", () => {
  const photos = ["a", "b", "c", "d"].map((id) => ({ id }));
  const mounted = (index: number, failedIds: string[] = []) =>
    getMountedPhotos(photos, index, { keepNeighbours: true, failedIds })
      .map(({ id }) => id)
      .join("");

  it("keeps the photos on both sides of the current one, never more", () => {
    expect([0, 1, 2, 3].map((index) => mounted(index))).toStrictEqual([
      "ab",
      "abc",
      "bcd",
      "cd",
    ]);
  });

  it("drops a neighbour that failed, so reaching it asks for it again", () => {
    expect(mounted(1, ["c"])).toBe("ab");
    expect(mounted(2, ["c"])).toBe("bcd");
  });

  it("mounts a lone photo once and copes with none", () => {
    const options = { keepNeighbours: true, failedIds: [] };

    expect(getMountedPhotos([{ id: "a" }], 0, options)).toHaveLength(1);
    expect(getMountedPhotos([], 0, options)).toStrictEqual([]);
  });
});

describe("getNextPhotoUrl", () => {
  const images = [{ url: "https://a/1" }, { url: "https://a/2" }, {}];

  it("returns the photo after the current one", () => {
    expect(getNextPhotoUrl(images, 0)).toBe("https://a/2");
  });

  it("returns nothing on the last photo", () => {
    expect(getNextPhotoUrl(images, 2)).toBeUndefined();
    expect(getNextPhotoUrl(images, 5)).toBeUndefined();
  });

  it("returns nothing when the next photo has no url", () => {
    expect(getNextPhotoUrl(images, 1)).toBeUndefined();
  });

  it("copes with a card that has no images", () => {
    expect(getNextPhotoUrl(undefined, 0)).toBeUndefined();
  });
});

describe("getPrefetchUrls", () => {
  it("keeps the next photo and the next card's first photo, in that order", () => {
    expect(
      getPrefetchUrls({
        nextPhotoUrl: "https://a/2",
        nextCardPhotoUrl: "https://b/1",
      }),
    ).toStrictEqual(["https://a/2", "https://b/1"]);
  });

  it("drops the empty and repeated ones", () => {
    expect(
      getPrefetchUrls({ nextPhotoUrl: "", nextCardPhotoUrl: null }),
    ).toStrictEqual([]);
    expect(
      getPrefetchUrls({
        nextPhotoUrl: "https://a/1",
        nextCardPhotoUrl: "https://a/1",
      }),
    ).toStrictEqual(["https://a/1"]);
  });
});

describe("prefetchPhotos", () => {
  it("prefetches the given photos with the memory-disk policy the card reads with", async () => {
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
