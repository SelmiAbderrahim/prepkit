/**
 * Content-Security-Policy construction.
 *
 * The threat this closes: a member types answers, job posts and a provider
 * key into the practice pages. Without a CSP, any XSS (reflected, stored, or
 * introduced by a dependency) runs with an unrestricted `connect-src` and can
 * post that text, the key and the session to any origin. The
 * policy below is nonce-based rather than allowlist-based because an
 * allowlist of hosts is bypassable through any JSONP-ish endpoint on an
 * allowed host, while a per-request nonce is not guessable by injected
 * markup.
 *
 * Flow: `src/middleware.ts` mints the nonce, writes it onto the *request*
 * headers (Next reads `content-security-policy` off the request to stamp its
 * own bootstrap `<script>` tags — see
 * `next/dist/server/app-render/get-script-nonce-from-header`) and onto the
 * *response* headers (what the browser enforces). `src/app/[locale]/layout.tsx`
 * reads {@link NONCE_HEADER} back out so the theme script gets the same value.
 *
 * On `'strict-dynamic'`, which this policy deliberately does NOT use: it makes
 * browsers ignore `'self'` and every host entry in `script-src`, trusting only
 * nonced scripts and what they load. Next cannot ship under that today —
 * `PreloadChunks` (`next/dist/esm/shared/lib/lazy-dynamic/preload-chunks.js`,
 * the component behind every `next/dynamic` import) calls
 * `ReactDOM.preload(href, { as: "script", fetchPriority: "low" })` with no
 * nonce, so each of those `<link rel=preload>` tags is refused. The chunk
 * still arrives later via webpack's script-created loader, so the app works,
 * but every page load loses its preloads and logs violations — which would
 * also drown out any real report. Revisit when Next threads the nonce
 * through that component.
 *
 * What `'self'` costs without it: an injected `<script src>` pointing at our
 * own origin would execute. The origin serves hashed immutable chunks, JSON
 * behind `X-Content-Type-Options: nosniff` — no user-controlled
 * file is ever served from it. Inline injection, the shape that actually
 * shows up, stays blocked: `'unsafe-inline'` is absent and the nonce rotates
 * per request.
 */

/**
 * Request header carrying the nonce from middleware to Server Components.
 * Not a standard header — it exists only so the render can read the value
 * middleware generated, since the render cannot see the response headers.
 */
export const NONCE_HEADER = "x-nonce";

/** The response (and mirrored request) header the browser enforces. */
export const CSP_HEADER = "content-security-policy";

/**
 * `Permissions-Policy` value. Every powerful feature the app never uses is
 * denied outright, so injected script cannot prompt for them either.
 * Shipped from `next.config.mjs` (not here) so it applies to every response,
 * including the paths the middleware `matcher` skips (`/api/*`,
 * `/_next/static/*`); the literal is duplicated there and pinned by
 * `src/test/security-headers.test.ts`.
 */
export const PERMISSIONS_POLICY =
  "accelerometer=(), autoplay=(), camera=(), display-capture=(), " +
  "encrypted-media=(), fullscreen=(), geolocation=(), gyroscope=(), " +
  "magnetometer=(), microphone=(), midi=(), payment=(), " +
  "picture-in-picture=(), publickey-credentials-get=(), " +
  "screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()";

/**
 * `next/image` `remotePatterns` in `next.config.mjs`. Next proxies remote
 * images through `/_next/image` (same origin), so `'self'` already covers the
 * optimized path; these cover an `unoptimized` render of the same sources.
 */
const IMAGE_HOSTS = [
  "https://images.unsplash.com",
  "https://avatars.githubusercontent.com",
];

export type ContentSecurityPolicyOptions = {
  /** Per-request nonce from {@link generateNonce}, unquoted and unprefixed. */
  nonce: string;
  /**
   * `next dev` only. React Refresh compiles modules with `eval`, and the Next
   * error overlay renders in a same-origin iframe; neither exists in a
   * production build, so the production policy keeps `'unsafe-eval'` out.
   */
  isDevelopment?: boolean;
};

/**
 * Build the policy string. Pure — takes the nonce rather than minting one so
 * the caller controls per-request generation and tests stay deterministic.
 */
export function buildContentSecurityPolicy({
  nonce,
  isDevelopment = false,
}: ContentSecurityPolicyOptions): string {
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    // The nonce is what lets `'unsafe-inline'` stay out: Next's inline flight
    // scripts and the next-themes pre-paint script carry it, injected markup
    // cannot. Host sources keep working alongside a nonce — only
    // `'unsafe-inline'` is ignored once one is present.
    [
      "script-src",
      [
        "'self'",
        `'nonce-${nonce}'`,
        ...(isDevelopment ? ["'unsafe-eval'"] : []),
      ],
    ],
    // Tailwind ships as a static stylesheet, but `next/font` inlines its
    // `@font-face` block and React writes `style` attributes, both of which
    // count as inline styles. A style-src nonce would have to be threaded
    // through every one of those, and style injection is not the vector this
    // policy exists to stop — script execution is.
    ["style-src", ["'self'", "'unsafe-inline'"]],
    // `data:` allows small images that are inlined as data: URLs.
    ["img-src", ["'self'", "data:", ...IMAGE_HOSTS]],
    ["font-src", ["'self'", "data:"]],
    // tRPC and better-auth are same-origin. `'self'`
    // also covers the dev HMR websocket, which shares the page's origin.
    // The exact BYOK endpoint also needs to work after client navigation from
    // another page. The credential helper independently pins it and refuses
    // redirects; no arbitrary provider origin or local endpoint is allowed.
    [
      "connect-src",
      [
        "'self'",
        "https://openrouter.ai/api/v1/chat/completions",
        // OpenRouter OAuth PKCE: the browser exchanges a one-time code (with
        // a verifier that never leaves the tab) for the member's key.
        "https://openrouter.ai/api/v1/auth/keys",
      ],
    ],
    ["worker-src", ["'self'"]],
    ["manifest-src", ["'self'"]],
    // Nothing embeds a cross-origin frame — PDF downloads are
    // top-level navigations (`window.location.assign` / `window.open`), which
    // CSP does not restrict. `'self'` rather than `'none'` keeps the Next dev
    // error overlay working without widening the production surface.
    ["frame-src", ["'self'"]],
    // Mirrors the `X-Frame-Options: DENY` already set in `next.config.mjs`;
    // this is the modern directive browsers actually prefer.
    ["frame-ancestors", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["object-src", ["'none'"]],
  ];

  return directives
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

/**
 * 128 bits of CSPRNG output, base64-encoded — the length the CSP spec
 * recommends. Uses the Web Crypto global rather than `node:crypto` because
 * middleware runs in the edge runtime.
 */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
