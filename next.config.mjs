import { fileURLToPath } from "node:url";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin(
  fileURLToPath(new URL("./src/i18n/request.ts", import.meta.url)),
);

const isAnalyze = process.env.ANALYZE === "true";

/**
 * Test-only route modules are named `<name>.e2e.ts`, which Next treats as a
 * route ONLY while `e2e.ts` is in `pageExtensions`. Adding it takes an
 * explicit `E2E_ENABLED=true` at BUILD time, so a production build leaves
 * `src/app/api/test/seed-session/route.e2e.ts` — a route that mints a
 * better-auth session for any email — out of `output: standalone` entirely.
 * The path then 404s from the router, and a leaked `E2E_SEED_SECRET` has no
 * handler in the image to unlock.
 *
 * Mirrors `e2eEnabled()` in `src/lib/e2e.ts`, which re-checks the same flag
 * at request time. Duplicated as a literal on purpose: this file is `.mjs`
 * and loads before the `@/*` path alias exists.
 */
const e2eRoutesEnabled = process.env.E2E_ENABLED === "true";

/** @type {import('next').NextConfig} */
const baseConfig = {
  // Opt-in separate build directory, so a local preview server can run
  // beside another process that owns `.next` (default unchanged).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  skipTrailingSlashRedirect: true,
  // Canonicals and locale alternates must be in server <head> for every crawler.
  htmlLimitedBots: /.*/,
  // Spread, not a key with a ternary value: omitting `pageExtensions`
  // entirely is what keeps Next's own default list in force for a
  // production build.
  ...(e2eRoutesEnabled
    ? { pageExtensions: ["e2e.ts", "e2e.tsx", "ts", "tsx", "js", "jsx"] }
    : {}),

  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
    ],
  },

  experimental: {
    globalNotFound: true,
    optimizePackageImports: ["lucide-react"],
  },

  // Prompt 70 P1-1 (HTML budget): every client component reference in a
  // page's RSC payload lists all the JavaScript chunks of its route entry,
  // and a page carries 30 to 40 such references. Fewer, larger shared chunks
  // per entry keep each list short (Next's default allows 25). Client build
  // only; the server bundles and the framework/lib groups are untouched.
  webpack(config, { isServer, dev }) {
    const split = config.optimization?.splitChunks;
    if (!isServer && !dev && split && typeof split === "object")
      split.maxInitialRequests = 4;
    return config;
  },

  // Static security headers. `Content-Security-Policy` is deliberately NOT
  // here: it carries a per-request nonce, so it is emitted by
  // `src/middleware.ts` instead. Setting a second, nonce-less CSP here would
  // not weaken that one — the browser enforces every CSP header it receives —
  // it would break the app, because the nonce-less copy would block the very
  // inline scripts the nonced copy allows.
  //
  // Everything below is request-independent, so it belongs here rather than in
  // middleware: this runs for `/api/*` and `/_next/static/*` too, which the
  // middleware `matcher` skips.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          // Deny every powerful browser feature the app never asks for, so
          // injected script cannot prompt for them either. Kept in sync with
          // `PERMISSIONS_POLICY` in `src/lib/security/csp.ts` by
          // `src/test/security-headers.test.ts` — this file is `.mjs` and
          // cannot import the TypeScript constant.
          {
            key: "Permissions-Policy",
            value:
              "accelerometer=(), autoplay=(), camera=(), display-capture=(), " +
              "encrypted-media=(), fullscreen=(), geolocation=(), gyroscope=(), " +
              "magnetometer=(), microphone=(), midi=(), payment=(), " +
              "picture-in-picture=(), publickey-credentials-get=(), " +
              "screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()",
          },
        ],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/_next/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
};

let config = baseConfig;

if (isAnalyze) {
  const withBundleAnalyzer = (await import("@next/bundle-analyzer")).default({
    enabled: true,
  });
  config = withBundleAnalyzer(baseConfig);
}

export default withNextIntl(config);
