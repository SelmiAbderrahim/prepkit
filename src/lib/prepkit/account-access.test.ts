import { describe, expect, it } from "vitest";

import {
  DEFAULT_RETRY_AFTER_SECONDS,
  decodeReturnToken,
  encodeReturnToken,
  isMagicLinkTokenShape,
  looksLikeEmail,
  magicLinkConsumeHref,
  magicLinkStateFor,
  prepkitMagicLinkEmailUrl,
  retryAfterHeader,
  retryAfterSeconds,
  returnPathFromQuery,
  signInCallbacks,
  tokenFingerprint,
  verifyScreenFor,
} from "./account-access";

const token = "A".repeat(32);

describe("PrepKit account-access policy", () => {
  it.each([token, "a".repeat(32), "Z".repeat(32)])(
    "accepts token %s",
    (value) => {
      expect(isMagicLinkTokenShape(value)).toBe(true);
    },
  );

  it.each([null, 1, "a".repeat(31), "a".repeat(33), `${"a".repeat(31)}1`])(
    "rejects malformed token %#",
    (value) => expect(isMagicLinkTokenShape(value)).toBe(false),
  );

  it.each([
    [null, 60],
    ["", 60],
    ["x", 60],
    ["0", 1],
    ["15", 15],
    ["999999", 86400],
    [" 20 ", 20],
    ["1234567", 60],
  ])("parses Retry-After %#", (header, expected) => {
    expect(retryAfterSeconds(header)).toBe(expected);
  });
  it("honours a custom fallback", () => {
    expect(retryAfterSeconds(undefined, 12)).toBe(12);
    // Prompt 58: either limiter's header yields the real wait.
    expect(retryAfterHeader(new Headers({ "Retry-After": "300" }))).toBe("300");
    expect(retryAfterHeader(new Headers({ "X-Retry-After": "42" }))).toBe("42");
    expect(
      retryAfterHeader(
        new Headers({ "Retry-After": "300", "X-Retry-After": "42" }),
      ),
    ).toBe("300");
    expect(retryAfterHeader(new Headers())).toBeNull();
    expect(DEFAULT_RETRY_AFTER_SECONDS).toBe(60);
  });

  it("round-trips unicode return paths using base64url", () => {
    const path = "/ar/search?q=خوارزميات&category=algorithms";
    const encoded = encodeReturnToken(path);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeReturnToken(encoded)).toBe(path);
    expect(decodeReturnToken(null)).toBeNull();
    expect(decodeReturnToken("bad=")).toBeNull();
    expect(decodeReturnToken("_")).toBeNull();
    expect(decodeReturnToken("a".repeat(1025))).toBeNull();
  });

  it("prefers a safe next path, then a safe return token", () => {
    const encoded = encodeReturnToken("/en/member/settings");
    expect(returnPathFromQuery({ next: "/en/search", r: encoded }, "en")).toBe(
      "/en/search",
    );
    expect(
      returnPathFromQuery({ next: "https://evil.invalid", r: encoded }, "en"),
    ).toBe("/en/member/settings");
    expect(returnPathFromQuery({ r: [encoded] }, "en")).toBeNull();
  });

  it("builds callbacks accepted by the relative callback contract", () => {
    expect(signInCallbacks("en", null)).toEqual({
      callbackURL: "/en/sign-in/complete",
      errorCallbackURL: "/en/sign-in/verify?state=failed",
    });
    const callbacks = signInCallbacks("ar", "/ar/member/settings?tab=privacy");
    expect(callbacks.callbackURL).toMatch(
      /^\/ar\/sign-in\/complete\?r=[\w-]+$/,
    );
    expect(callbacks.errorCallbackURL).toMatch(
      /^\/ar\/sign-in\/verify\?state=failed&r=[\w-]+$/,
    );
  });

  it("rewrites only same-origin PrepKit magic links", () => {
    const r = encodeReturnToken("/en/search?q=graph");
    const source = `https://auth.example/api/auth/magic-link/verify?token=${token}&callbackURL=${encodeURIComponent(`/en/sign-in/complete?r=${r}`)}`;
    const rewritten = new URL(prepkitMagicLinkEmailUrl(source));
    expect(rewritten.pathname).toBe("/en/sign-in/verify");
    expect(rewritten.searchParams.get("token")).toBe(token);
    expect(rewritten.searchParams.get("next")).toBe("/en/search?q=graph");

    for (const unchanged of [
      "not a url",
      "https://auth.example/link",
      `https://auth.example/link?token=${token}&callbackURL=%`,
      `https://auth.example/link?token=${token}&callbackURL=${encodeURIComponent("http://[")}`,
      `https://auth.example/link?token=${token}&callbackURL=https%3A%2F%2Fevil.invalid%2Fen%2Fsign-in%2Fcomplete`,
      `https://auth.example/link?token=${token}&callbackURL=/xx/sign-in/complete`,
      `https://auth.example/link?token=${token}&callbackURL=/en/login`,
    ])
      expect(prepkitMagicLinkEmailUrl(unchanged)).toBe(unchanged);
  });

  it("builds a consuming endpoint without exposing another origin", () => {
    const href = magicLinkConsumeHref("en", token, "/en/member");
    const url = new URL(href, "https://local.invalid");
    expect(url.pathname).toBe("/api/auth/magic-link/verify");
    expect(url.searchParams.get("token")).toBe(token);
    expect(url.searchParams.get("callbackURL")).toMatch(
      /^\/en\/sign-in\/complete/,
    );
  });

  it("classifies token and verify screens at the exact expiry boundary", () => {
    const now = new Date("2026-09-26T12:00:00.000Z");
    expect(magicLinkStateFor(undefined, now)).toBe("missing");
    expect(
      magicLinkStateFor({ expiresAt: new Date(now.getTime() + 1) }, now),
    ).toBe("valid");
    expect(magicLinkStateFor({ expiresAt: now }, now)).toBe("expired");
    expect(
      verifyScreenFor({ state: "unavailable", failed: false, signedIn: false }),
    ).toBe("unavailable");
    expect(
      verifyScreenFor({ state: "valid", failed: false, signedIn: false }),
    ).toBe("consume");
    expect(
      verifyScreenFor({ state: "valid", failed: true, signedIn: false }),
    ).toBe("invalid");
    expect(
      verifyScreenFor({ state: "expired", failed: false, signedIn: true }),
    ).toBe("expired");
    expect(
      verifyScreenFor({ state: null, failed: false, signedIn: true }),
    ).toBe("alreadyUsed");
    expect(
      verifyScreenFor({ state: "missing", failed: false, signedIn: false }),
    ).toBe("invalid");
  });

  it("validates email bounds and fingerprints deterministically", () => {
    expect(looksLikeEmail(" member@example.invalid ")).toBe(true);
    expect(looksLikeEmail("a@b")).toBe(false);
    expect(looksLikeEmail("a @b.test")).toBe(false);
    expect(looksLikeEmail(`${"a".repeat(250)}@x.test`)).toBe(false);
    expect(tokenFingerprint(token)).toBe(tokenFingerprint(token));
    expect(tokenFingerprint(token)).not.toBe(tokenFingerprint("B".repeat(32)));
  });
});
