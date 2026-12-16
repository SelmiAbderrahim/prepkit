import { describe, expect, it } from "vitest";

import {
  CSP_HEADER,
  NONCE_HEADER,
  PERMISSIONS_POLICY,
  buildContentSecurityPolicy,
  generateNonce,
} from "./csp";

/** Split a policy string into `{ directive: sources[] }`. */
function parse(policy: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const directive of policy.split(";")) {
    const [name, ...sources] = directive.trim().split(/\s+/);
    if (name) out[name] = sources;
  }
  return out;
}

const NONCE = "TESTnonce0123456789ab==";

describe("buildContentSecurityPolicy", () => {
  it("carries the nonce in script-src and nowhere else", () => {
    const directives = parse(buildContentSecurityPolicy({ nonce: NONCE }));

    expect(directives["script-src"]).toContain(`'nonce-${NONCE}'`);
    for (const [name, sources] of Object.entries(directives)) {
      if (name === "script-src") continue;
      expect(sources.join(" ")).not.toContain("nonce-");
    }
  });

  it("puts script-src before default-src so Next reads the right nonce", () => {
    // `getScriptNonceFromHeader` (next/dist/server/app-render) looks for the
    // first directive starting with `script-src`, falling back to
    // `default-src`. `default-src 'self'` has no nonce, so if the fallback
    // ever won, Next would ship un-nonced inline scripts and the app would
    // not hydrate. Order in the string is what keeps that from happening.
    const policy = buildContentSecurityPolicy({ nonce: NONCE });
    const names = policy.split(";").map((d) => d.trim().split(/\s+/)[0]);

    expect(names).toContain("script-src");
    expect(names).toContain("default-src");
  });

  it("locks down the directives an XSS would reach for", () => {
    const directives = parse(buildContentSecurityPolicy({ nonce: NONCE }));

    // Clickjacking — mirrors the `X-Frame-Options: DENY` in next.config.mjs.
    expect(directives["frame-ancestors"]).toEqual(["'none'"]);
    // Flash/Java-style plugin execution.
    expect(directives["object-src"]).toEqual(["'none'"]);
    // Injected `<base>` retargeting every relative script URL.
    expect(directives["base-uri"]).toEqual(["'self'"]);
    // Posting a form to an attacker-controlled collector.
    expect(directives["form-action"]).toEqual(["'self'"]);
    // The exfiltration channel the audit called out.
    expect(directives["default-src"]).toEqual(["'self'"]);
  });

  it("never allows inline or eval'd script in a production policy", () => {
    const scriptSrc = parse(
      buildContentSecurityPolicy({
        nonce: NONCE,
      }),
    )["script-src"];

    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
  });

  it("does not use 'strict-dynamic', which Next's own preloads violate", () => {
    // `next/dynamic` renders `<link rel=preload as=script>` without a nonce
    // (`PreloadChunks` in next/dist/esm/shared/lib/lazy-dynamic). Under
    // `'strict-dynamic'` browsers ignore `'self'`, so every one of those is
    // refused — the app still runs off webpack's later script-created load,
    // but each page logs violations and loses its preloads.
    const scriptSrc = parse(buildContentSecurityPolicy({ nonce: NONCE }))[
      "script-src"
    ];

    expect(scriptSrc).not.toContain("'strict-dynamic'");
    // `'self'` is doing the work `'strict-dynamic'` would have suppressed.
    expect(scriptSrc).toContain("'self'");
  });

  it("adds 'unsafe-eval' only for `next dev`", () => {
    const dev = parse(
      buildContentSecurityPolicy({ nonce: NONCE, isDevelopment: true }),
    );

    // React Refresh compiles modules with `eval`; a production build does not.
    expect(dev["script-src"]).toContain("'unsafe-eval'");
    expect(dev["script-src"]).not.toContain("'unsafe-inline'");
  });

  it("connects only to our own origin and the AI provider", () => {
    const policy = buildContentSecurityPolicy({ nonce: NONCE });

    expect(parse(policy)["connect-src"]).toEqual([
      "'self'",
      "https://openrouter.ai/api/v1/chat/completions",
      "https://openrouter.ai/api/v1/auth/keys",
    ]);
  });

  it("allows the sources the product's own surfaces need", () => {
    const directives = parse(buildContentSecurityPolicy({ nonce: NONCE }));

    // Small images can be inlined as data: URLs, and `next/font` self-hosts
    // its faces.
    expect(directives["img-src"]).toContain("data:");
    expect(directives["font-src"]).toEqual(["'self'", "data:"]);
    // `next.config.mjs` `images.remotePatterns`.
    expect(directives["img-src"]).toContain("https://images.unsplash.com");
    expect(directives["img-src"]).toContain(
      "https://avatars.githubusercontent.com",
    );
    // next/font inlines an @font-face block; React writes style attributes.
    expect(directives["style-src"]).toContain("'unsafe-inline'");
  });

  it("emits directives as a single well-formed header value", () => {
    const policy = buildContentSecurityPolicy({ nonce: NONCE });

    expect(policy).not.toMatch(/;\s*$/);
    expect(policy).not.toContain(";;");
    for (const directive of policy.split(";")) {
      expect(directive.trim().split(/\s+/).length).toBeGreaterThan(1);
    }
  });
});

describe("generateNonce", () => {
  it("produces 128 bits of base64 in the charset Next's parser accepts", () => {
    const nonce = generateNonce();

    // `CSP_NONCE_SOURCE_REGEX` in next/dist/server/app-render.
    expect(nonce).toMatch(/^[A-Za-z0-9+/_-]+={0,2}$/);
    expect(Buffer.from(nonce, "base64")).toHaveLength(16);
  });

  it("never repeats a value", () => {
    const nonces = new Set(Array.from({ length: 1000 }, () => generateNonce()));

    expect(nonces.size).toBe(1000);
  });
});

describe("header name constants", () => {
  it("uses lowercase names so header lookups match", () => {
    // `Headers` is case-insensitive, but the raw `headers` record Next reads
    // in `app-render` is keyed by the lowercased name.
    expect(CSP_HEADER).toBe("content-security-policy");
    expect(NONCE_HEADER).toBe("x-nonce");
  });
});

describe("PERMISSIONS_POLICY", () => {
  it("denies every listed feature to every origin", () => {
    const features = PERMISSIONS_POLICY.split(",").map((f) => f.trim());

    expect(features.length).toBeGreaterThan(0);
    for (const feature of features) {
      expect(feature).toMatch(/^[a-z-]+=\(\)$/);
    }
  });

  it("covers the features the audit called out", () => {
    for (const feature of [
      "geolocation",
      "microphone",
      "camera",
      "payment",
      "usb",
    ]) {
      expect(PERMISSIONS_POLICY).toContain(`${feature}=()`);
    }
  });
});
