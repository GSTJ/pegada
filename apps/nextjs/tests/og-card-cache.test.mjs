import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";

/**
 * A dog's share card changes when the dog is edited, approved, banned or
 * deleted, and `ImageResponse` defaults to telling every cache to keep it for
 * a year. This runs the real route and reads the headers off what it returns.
 * Only what needs a database, a photo host or a request is stubbed, and the
 * JSX is compiled here because Node strips types but not JSX.
 */
const STUBS = {
  "./get-dog": `
    export const getDog = async () => globalThis.card.dog;
    export const getDogImage = () => "https://photos.test/dog.webp";
    export const getDogTagline = () => "";`,
  "@/lib/og-photo": `export const loadOgPhoto = async () => globalThis.card.photo;`,
  "@/lib/og-assets": `export const getOgAssets = async () => ({});`,
  "@/lib/translate": `export const t = (key) => key;`,
  "@/lib/get-safe-locale": `export const getSafeLocale = () => "en-us";`,
};

registerHooks({
  resolve: (specifier, context, nextResolve) => {
    if (specifier in STUBS) {
      const source = encodeURIComponent(STUBS[specifier]);
      return { url: `data:text/javascript,${source}`, shortCircuit: true };
    }
    return nextResolve(
      specifier === "next/og" ? "next/og.js" : specifier,
      context,
    );
  },
  load: (url, context, nextLoad) => {
    if (!url.endsWith(".tsx")) return nextLoad(url, context);

    const { outputText } = ts.transpileModule(
      readFileSync(fileURLToPath(url), "utf8"),
      {
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ESNext,
        },
      },
    );

    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { default: renderCard } =
  await import("../src/app/[locale]/dog/[id]/opengraph-image.tsx");

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const CARDS = {
  "a dog": { dog: { name: "Rex" }, photo: PIXEL },
  "a missing dog": { dog: null },
  "a dog whose photo would not load": { dog: { name: "Rex" } },
};

for (const [name, card] of Object.entries(CARDS)) {
  test(`the card for ${name} is cached briefly and only by the CDN`, async () => {
    globalThis.card = card;
    const response = await renderCard({
      params: Promise.resolve({ id: "dog_123" }),
    });
    await response.arrayBuffer();

    const directives = Object.fromEntries(
      response.headers
        .get("cache-control")
        .split(",")
        .map((directive) => directive.trim().split("=")),
    );

    // The browser and the scraper ask again every time.
    assert.equal(directives["max-age"], "0");
    assert.ok(!("immutable" in directives));
    // Vercel's CDN stores a function response only with `s-maxage`, and that
    // number is how long a banned or deleted dog can still be served.
    assert.ok(Number(directives["s-maxage"]) > 0);
    assert.ok(Number(directives["s-maxage"]) <= 300);
    assert.ok(!("stale-while-revalidate" in directives));
  });
}
