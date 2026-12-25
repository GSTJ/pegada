import { renderToStaticMarkup } from "react-dom/server";

import { useAvatarSource } from "./use-avatar-source";

const url = "https://images.pegada.app/dogs/luna";
const thumbnailUrl = `${url}-thumbnail`;
const blurhash = "LEHV6nWB2yk8pyo0adR*.7kCMdnj";

type Photo = Parameters<typeof useAvatarSource>[0];

/** The URL an avatar settles on after this many failed loads. */
const uriAfterFailures = (photo: Photo, failures: number) => {
  let uri: string | undefined;
  let left = failures;

  const Avatar = () => {
    const { source, onError } = useAvatarSource(photo);
    uri = source.uri;

    if (left > 0) {
      left -= 1;
      onError();
    }

    return null;
  };

  renderToStaticMarkup(<Avatar />);

  return uri;
};

test("draws the small copy of a photo", () => {
  expect(uriAfterFailures({ url, thumbnailUrl, blurhash }, 0)).toBe(
    thumbnailUrl,
  );
});

test("draws the original when the photo has no small copy", () => {
  expect(uriAfterFailures({ url, thumbnailUrl: null, blurhash }, 0)).toBe(url);
});

test("draws the original when the server predates the copies", () => {
  expect(uriAfterFailures({ url, blurhash }, 0)).toBe(url);
});

test("falls back to the original when the copy does not load", () => {
  expect(uriAfterFailures({ url, thumbnailUrl, blurhash }, 1)).toBe(url);
});

test("stays on the original when that fails too, instead of trying forever", () => {
  expect(uriAfterFailures({ url, thumbnailUrl, blurhash }, 2)).toBe(url);
  expect(uriAfterFailures({ url, thumbnailUrl, blurhash }, 3)).toBe(url);
});
