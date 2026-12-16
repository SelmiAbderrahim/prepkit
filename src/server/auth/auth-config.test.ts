import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  __getEmailOutbox,
  __resetEmailOutbox,
  __setEmailClientForTesting,
  createInMemoryClient,
} from "@/server/email";
import {
  __getMagicLinkOutbox,
  __resetMagicLinkOutbox,
} from "./magic-link-mailer";

import {
  auth,
  authBaseUrlFor,
  authSecretFor,
  emailPasswordEnabled,
  secureCookiesForUrl,
  sendConfiguredMagicLink,
  trustedOriginsFor,
} from "./auth";

const SEED_SECRET = "x".repeat(24);

beforeEach(() => {
  __resetEmailOutbox();
  __resetMagicLinkOutbox();
  __setEmailClientForTesting(createInMemoryClient());
});

afterEach(() => __setEmailClientForTesting(null));

describe("authBaseUrlFor", () => {
  it("uses a safe local origin while build-time env validation is skipped", () => {
    expect(authBaseUrlFor(undefined, undefined)).toBe("http://localhost:3000");
    expect(authBaseUrlFor(undefined, "https://public.example")).toBe(
      "https://public.example",
    );
    expect(
      authBaseUrlFor("https://auth.example", "https://public.example"),
    ).toBe("https://auth.example");
  });
});

describe("authSecretFor", () => {
  it("uses an inert placeholder only while validation is explicitly skipped", () => {
    expect(authSecretFor(undefined, true)).toBe(
      "build-placeholder-not-a-real-credential",
    );
    expect(authSecretFor(undefined, false)).toBeUndefined();
    expect(authSecretFor("configured-secret", true)).toBe("configured-secret");
  });
});

describe("emailPasswordEnabled", () => {
  it("is enabled only when the whole e2e surface is unlocked", () => {
    expect(
      emailPasswordEnabled({
        E2E_ENABLED: "true",
        E2E_SEED_SECRET: SEED_SECRET,
      }),
    ).toBe(true);
  });

  it("is disabled in a normal production deploy (no seed secret)", () => {
    expect(
      emailPasswordEnabled({
        E2E_ENABLED: "true",
        E2E_SEED_SECRET: undefined,
      }),
    ).toBe(false);
    expect(emailPasswordEnabled({})).toBe(false);
  });

  it("stays disabled when only the seed secret leaks into the environment", () => {
    // Without `E2E_ENABLED` the secret is inert, so `/api/auth/sign-up/email`
    // is not mounted — the same condition that keeps the seed route closed.
    expect(emailPasswordEnabled({ E2E_SEED_SECRET: SEED_SECRET })).toBe(false);
  });
});

describe("secureCookiesForUrl", () => {
  it("requires Secure cookies for an HTTPS canonical URL", () => {
    expect(secureCookiesForUrl("https://app.example.test")).toBe(true);
  });

  it("does not force Secure over plain HTTP (dev / CI e2e)", () => {
    expect(secureCookiesForUrl("http://localhost:3000")).toBe(false);
  });
});

describe("trustedOriginsFor", () => {
  it("returns the distinct origins of the given URLs", () => {
    expect(
      trustedOriginsFor(
        "https://app.example.test/sign-in",
        "https://app.example.test",
      ),
    ).toEqual(["https://app.example.test"]);
  });

  it("skips undefined and unparseable values without throwing", () => {
    expect(
      trustedOriginsFor(undefined, "not a url", "http://localhost:3000"),
    ).toEqual(["http://localhost:3000"]);
  });
});

describe("configured magic-link delivery", () => {
  it("uses the default locale without a request and rewrites PrepKit links", async () => {
    await sendConfiguredMagicLink({
      email: "fixture@example.invalid",
      url: `https://app.test/api/auth/magic-link/verify?token=${"T".repeat(32)}&callbackURL=%2Fen%2Fsign-in%2Fcomplete`,
    });
    expect(__getEmailOutbox()[0]).toMatchObject({
      kind: "magicLink",
      locale: "en",
    });
    expect(__getMagicLinkOutbox()[0]?.url).toContain("/en/sign-in/verify");
  });

  it("resolves locale from request headers", async () => {
    await sendConfiguredMagicLink(
      {
        email: "fixture@example.invalid",
        url: "https://app.test/login?token=fixture",
      },
      new Request("https://app.test", {
        headers: { "accept-language": "ar" },
      }),
    );
    expect(__getEmailOutbox()[0]).toMatchObject({
      kind: "magicLink",
      locale: "ar",
    });
  });
});

describe("auth endpoint rate limits", () => {
  const ask = (path: string, init?: RequestInit) =>
    auth.handler(
      new Request(`${auth.options.baseURL}/api/auth${path}`, {
        ...init,
        headers: {
          "x-forwarded-for": "203.0.113.71",
          "content-type": "application/json",
        },
      }),
    );

  it("never limits the session read, and still limits sign-in", async () => {
    const context = await auth.$context;
    const before = context.rateLimit.enabled;
    context.rateLimit.enabled = true;
    try {
      const reads: number[] = [];
      for (let index = 0; index < 130; index += 1)
        reads.push((await ask("/get-session")).status);
      expect(new Set(reads)).toEqual(new Set([200]));

      const attempts: number[] = [];
      for (let index = 0; index < 8; index += 1)
        attempts.push(
          (await ask("/sign-in/magic-link", { method: "POST", body: "{}" }))
            .status,
        );
      expect(attempts).toContain(429);
    } finally {
      context.rateLimit.enabled = before;
    }
  });
});
