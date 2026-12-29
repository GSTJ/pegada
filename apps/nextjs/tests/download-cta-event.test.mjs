import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * The download CTA event is the only number that answers "does the share page
 * actually send anyone to a store". Its name and its property keys are what a
 * PostHog insight is saved against, so renaming either one silently breaks a
 * chart nobody is watching at the time.
 *
 * Imported straight from the TypeScript source: Node strips the types, and
 * this module deliberately depends on nothing but `magic-observability/web`.
 */
const analytics = await import("../src/services/analytics.ts");

test("the event name is the one the insight is saved against", () => {
  assert.equal(analytics.DOWNLOAD_CTA_CLICKED, "Download CTA Clicked");
});

test("a click on a shared link carries the referrer it arrived with", () => {
  // The same key `/store` sends on "Store Redirect", so the click and the
  // redirect it causes can be lined up on one property.
  assert.deepEqual(
    analytics.downloadCtaProperties({
      page: "dog_share",
      placement: "desktop_copy",
      store: "auto",
      dogId: "dog_123",
      referral: "ig",
    }),
    {
      page: "dog_share",
      placement: "desktop_copy",
      store: "auto",
      dog_id: "dog_123",
      ref: "ig",
    },
  );
});

test("ref is absent rather than null when nobody referred the visitor", () => {
  assert.equal(
    "ref" in
      analytics.downloadCtaProperties({
        page: "dog_share",
        placement: "desktop_copy",
        store: "auto",
        dogId: "dog_123",
      }),
    false,
  );
});

test("dog_id is absent rather than null when there is no dog", () => {
  // An explicit null is a value PostHog stores and shows in a breakdown,
  // which would put a "null" row next to the real dog ids.
  assert.equal(
    "dog_id" in
      analytics.downloadCtaProperties({
        page: "landing",
        placement: "hero",
        store: "play_store",
      }),
    false,
  );
});
