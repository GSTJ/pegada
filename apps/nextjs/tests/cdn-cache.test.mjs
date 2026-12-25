import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import nextConfig from "../next.config.mjs";

/**
 * A page the CDN keeps is served to everyone, so a pattern that grows to cover
 * one more route can show a deleted dog, or one visitor's language to the
 * next. Both checks run on Next's own matching code. If Next moves these
 * modules the import throws, and the fix is to point it at the new path.
 */
const require = createRequire(import.meta.url);
const { pathToRegexp } = require("next/dist/compiled/path-to-regexp");
const {
  matchHas,
} = require("next/dist/shared/lib/router/utils/prepare-destination");

const rules = await nextConfig.headers();

/** What the CDN is told to do with a request, or undefined for nothing. */
const cdnCacheControl = (path, headers = {}) =>
  rules
    .filter(
      (rule) =>
        pathToRegexp(rule.source).test(path) &&
        matchHas({ headers }, {}, rule.has, rule.missing),
    )
    .flatMap((rule) => rule.headers)
    .find(({ key }) => key === "Vercel-CDN-Cache-Control")?.value;

const CACHED_PAGES = [
  "/pt-br",
  "/pt-br/privacy-policy",
  "/pt-br/terms-of-use",
  "/pt-br/delete-account",
];

test("the CDN keeps the four Portuguese pages", () => {
  for (const path of CACHED_PAGES) {
    assert.equal(
      cdnCacheControl(path),
      "max-age=86400, stale-while-revalidate=2592000",
      path,
    );
  }
});

test("the CDN keeps nothing else", () => {
  for (const path of [
    "/",
    "/privacy-policy",
    "/pt-br/dog/abc",
    "/pt-br/story",
    "/api/trpc/echo.get",
    "/store",
  ]) {
    assert.equal(cdnCacheControl(path), undefined, path);
  }
});

test("client-side navigations are left out", () => {
  for (const path of CACHED_PAGES) {
    assert.equal(cdnCacheControl(path, { rsc: "1" }), undefined, path);
  }
});
