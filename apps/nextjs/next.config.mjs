import createMDX from "@next/mdx";
import createNextIntlPlugin from "next-intl/plugin";

/**
 * Two `next dev` processes out of one checkout share `.next` and corrupt each
 * other's chunk cache. It presents as an app bug, not a tooling one: every
 * tRPC call starts answering 500 with `Cannot find module
 * './vendor-chunks/zod.js'` and the app shows "Oops - An error occurred while
 * logging in." Mid-capture that reads exactly like an auth regression
 * (.unistyles-migration/verify-r1/MATRIX-GATE.md, "Capture flakes hit on the
 * way"). The workaround so far has been to run the second server out of a
 * detached worktree, which every harness doc now has to repeat.
 *
 * Two servers on one port is impossible, so the port is already the unique
 * name each instance needs. `next dev` on the default port keeps writing to
 * `.next` so nothing about the ordinary single-server case changes; anything
 * with an explicit PORT gets its own directory.
 *
 * Dev only. `next build` and `next start` have to agree on a directory, and
 * PORT is routinely set for `start` and not for `build`.
 */
const devDistDir = () => {
  const port = process.env.PORT;

  if (process.env.NODE_ENV === "production" || !port || port === "3000") {
    return undefined;
  }

  return { distDir: `.next-${port}` };
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  // Streaming metadata moved the description into <body> for browsers, which
  // Lighthouse reads as missing. It buys nothing here: every route's metadata
  // is plain strings except `/dog/[id]`, and that page awaits the same cached
  // `getDog` at its top level with no Suspense, so nothing flushes earlier.
  htmlLimitedBots: /.*/,

  ...devDistDir(),

  experimental: {
    optimizeCss: true,
  },

  images: {
    // Next 15 only serves qualities named here. Keep the LCP hero at 90 and
    // use 75 for the lazy-loaded screenshot gallery.
    qualities: [75, 90],
  },

  // `src/lib/og-assets.ts` reads Gilroy TTFs from `packages/shared` (outside
  // this app's directory) and `public/logo.svg` off disk. Next's default
  // output file tracing only follows files it can see through static
  // imports/requires, and these are read with `node:fs` at a path built from
  // `process.cwd()`, so unless they are named here the serverless bundle
  // Vercel deploys ships without them and every shared dog gets a card in a
  // stock font, which `next dev` (running from the full repo checkout) never
  // surfaces.
  //
  // Values are globs relative to this file's directory (`apps/nextjs`, the
  // project root that `next build` and Vercel's build both use). The key is a
  // glob matched against the route path, with `contains: true`, so it is
  // written against Next's `opengraph-image` file convention rather than
  // against this app's own segment names: `[locale]`, `dog` and `[id]` are
  // ours to rename, and spelling them out here means a rename ships a
  // deployment that builds and typechecks and still loses the font.
  // `tests/og-image-assets.test.mjs` holds this key and those files together.
  outputFileTracingIncludes: {
    "**/{opengraph,twitter}-image": [
      "../../packages/shared/themes/fonts/Gilroy-*.ttf",
      "./public/logo.svg",
    ],
  },
  // Queue consumers import native/dynamic-require packages that webpack
  // can't statically analyse — resolve them at runtime instead.
  serverExternalPackages: [
    "sharp",
    "expo-server-sdk",
    "@vercel/queue",
    "cloudflare",
  ],
  /** Enables hot reloading for local packages without a build step */
  transpilePackages: ["@pegada/api", "@pegada/shared", "@pegada/database"],
  pageExtensions: ["js", "jsx", "ts", "tsx"],

  /** We already do linting and typechecking as separate tasks in CI */
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },

  /**
   * Lets Vercel's CDN keep these pages, so a visitor in Brazil gets the HTML
   * from Sao Paulo instead of waiting for a render in Virginia. Next marks
   * them `private`, and Vercel ranks this header above that. Browsers never
   * see it, and each deployment starts with an empty cache.
   *
   * The list is explicit because a page only belongs here if its HTML is the
   * same for everyone:
   *
   * - `/pt-br/dog/[id]` must stay out. A deleted or banned dog would stay
   *   visible for as long as the CDN kept the page.
   * - Unprefixed URLs answer by `Accept-Language` and cookie, and neither is
   *   in the cache key, so one visitor's language would reach the next.
   * - `/pt-br/story` has a form.
   *
   * `rsc` requests get a different body for the same URL, so they are left
   * out too.
   */
  headers: () =>
    [
      "/pt-br",
      "/pt-br/privacy-policy",
      "/pt-br/terms-of-use",
      "/pt-br/delete-account",
    ].map((source) => ({
      source,
      missing: [{ type: "header", key: "rsc" }],
      headers: [
        {
          key: "Vercel-CDN-Cache-Control",
          value: "max-age=86400, stale-while-revalidate=2592000",
        },
      ],
    })),

  /**
   * `/store` is a route handler, and the middleware's matcher excludes it from
   * next-intl, so it never gets a locale prefix. A visitor who copies
   * `/pt-br/store` out of somewhere would otherwise get a 404 on the one link
   * that is printed in an Instagram bio. Query strings are preserved by
   * default, which is what keeps `?ref=` alive across the hop.
   */
  redirects: () => [
    {
      source: "/:locale(en-us|pt-br)/store",
      destination: "/store",
      permanent: false,
    },
    /**
     * www is the canonical host, so the apex has to send visitors there. It
     * cannot send Apple and Google there: `swcd`, the daemon that installs
     * an app's associated domains, fetches
     * `https://<domain>/.well-known/apple-app-site-association` and treats
     * anything other than a direct 200 as a failure, and Android's domain
     * verifier does the same for `assetlinks.json`. Neither follows a
     * redirect. `apps/mobile/app.config.ts` declares
     * `applinks:pegada.app` alongside `applinks:www.pegada.app` and lists
     * both as Android verified hosts, so a blanket apex redirect silently
     * drops the apex half of every universal link: the OS never installs
     * the association and a shared `pegada.app/dog/<id>` opens in the
     * browser instead of the app, with no error anywhere to say why.
     *
     * The negative lookahead is what keeps the two well-known files
     * answering 200 on the apex while every other apex path still hops to
     * www. Query strings ride along on their own, Next preserves them
     * whenever the destination declares none.
     *
     * Inert until the "Redirect to www.pegada.app" setting is removed from
     * the `pegada.app` domain in the Vercel project. That redirect is a
     * whole-domain one applied at the platform's routing layer, ahead of
     * this deployment, and it has no path exclusions, so today it answers
     * 308 for `/.well-known/*` too and nothing here is ever reached.
     * Landing this first means clearing that setting is the only step left
     * and the apex never goes a deploy without a canonical redirect.
     */
    {
      source: "/:path((?!\\.well-known).*)",
      has: [{ type: "host", value: "pegada.app" }],
      destination: "https://www.pegada.app/:path",
      permanent: true,
    },
  ],
};

const withMDX = createMDX({
  extension: /\.mdx?$/,
});

const withNextIntl = createNextIntlPlugin("./i18n.ts");

export default withNextIntl(withMDX(nextConfig));
