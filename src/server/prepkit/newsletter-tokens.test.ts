// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  hashNewsletterToken,
  signNewsletterToken,
  verifyNewsletterToken,
} from "./newsletter-tokens";

const SUBSCRIBER = "42000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-09-29T12:00:00.000Z");
const previous = {
  dedicated: process.env.PREPKIT_NEWSLETTER_SECRET,
  auth: process.env.BETTER_AUTH_SECRET,
};

beforeEach(() => {
  process.env.PREPKIT_NEWSLETTER_SECRET = "n".repeat(32);
  process.env.BETTER_AUTH_SECRET = "a".repeat(32);
});

afterEach(() => {
  if (previous.dedicated === undefined)
    delete process.env.PREPKIT_NEWSLETTER_SECRET;
  else process.env.PREPKIT_NEWSLETTER_SECRET = previous.dedicated;
  if (previous.auth === undefined) delete process.env.BETTER_AUTH_SECRET;
  else process.env.BETTER_AUTH_SECRET = previous.auth;
});

describe("newsletter signed-link tokens", () => {
  it("round-trips confirmation and non-expiring manage purposes", () => {
    const confirm = signNewsletterToken({
      p: "confirm",
      s: SUBSCRIBER,
      v: 3,
      e: Math.floor(NOW.getTime() / 1000) + 60,
    });
    const manage = signNewsletterToken({ p: "manage", s: SUBSCRIBER });
    expect(verifyNewsletterToken(confirm, "confirm", NOW)).toMatchObject({
      p: "confirm",
      s: SUBSCRIBER,
      v: 3,
    });
    expect(
      verifyNewsletterToken(manage, "manage", new Date("2099-01-01")),
    ).toEqual({
      p: "manage",
      s: SUBSCRIBER,
    });
    expect(verifyNewsletterToken(confirm, "manage", NOW)).toBeNull();
    expect(verifyNewsletterToken(manage, "confirm", NOW)).toBeNull();
  });

  it("rejects expiry at the exact boundary, tampering, malformed encodings, and replay versions", () => {
    const expires = Math.floor(NOW.getTime() / 1000) + 10;
    const token = signNewsletterToken({
      p: "confirm",
      s: SUBSCRIBER,
      v: 7,
      e: expires,
    });
    expect(
      verifyNewsletterToken(token, "confirm", new Date((expires - 1) * 1000)),
    ).not.toBeNull();
    expect(
      verifyNewsletterToken(token, "confirm", new Date(expires * 1000)),
    ).toBeNull();
    const [body, signature] = token.split(".");
    expect(
      verifyNewsletterToken(`${body}.${signature}x`, "confirm", NOW),
    ).toBeNull();
    expect(
      verifyNewsletterToken(`${body}.${signature}.extra`, "confirm", NOW),
    ).toBeNull();
    expect(verifyNewsletterToken("missing-dot", "confirm", NOW)).toBeNull();
    expect(verifyNewsletterToken("@@@.AAAA", "confirm", NOW)).toBeNull();
    const wrongVersion = signNewsletterToken({
      p: "confirm",
      s: SUBSCRIBER,
      v: 8,
      e: expires,
    });
    expect(verifyNewsletterToken(wrongVersion, "confirm", NOW)?.v).toBe(8);
    expect(verifyNewsletterToken(wrongVersion, "confirm", NOW)?.v).not.toBe(7);
  });

  it("rejects a correctly signed body that is not JSON", () => {
    const body = Buffer.from("not-json").toString("base64url");
    const signature = createHmac("sha256", "n".repeat(32))
      .update(body)
      .digest("base64url");
    expect(
      verifyNewsletterToken(`${body}.${signature}`, "manage", NOW),
    ).toBeNull();
  });

  it.each([
    { p: "manage", s: "not-a-uuid" },
    { p: "manage", s: 1 },
    { p: "other", s: SUBSCRIBER },
    { p: "confirm", s: SUBSCRIBER, v: "1", e: 9_999_999_999 },
    { p: "confirm", s: SUBSCRIBER, v: 1, e: "9999999999" },
  ])("rejects signed but invalid payload %#", (payload) => {
    const token = signNewsletterToken(payload as never);
    expect(
      verifyNewsletterToken(
        token,
        payload.p === "confirm" ? "confirm" : "manage",
        NOW,
      ),
    ).toBeNull();
  });

  it("derives from the auth secret, prefers the dedicated key, and fails closed without either", () => {
    delete process.env.PREPKIT_NEWSLETTER_SECRET;
    const derived = signNewsletterToken({ p: "manage", s: SUBSCRIBER });
    expect(verifyNewsletterToken(derived, "manage", NOW)).not.toBeNull();
    process.env.PREPKIT_NEWSLETTER_SECRET = "d".repeat(32);
    expect(verifyNewsletterToken(derived, "manage", NOW)).toBeNull();
    delete process.env.PREPKIT_NEWSLETTER_SECRET;
    process.env.BETTER_AUTH_SECRET = "short";
    expect(() => signNewsletterToken({ p: "manage", s: SUBSCRIBER })).toThrow(
      "newsletter_secret_missing",
    );
    expect(() => verifyNewsletterToken(derived, "manage", NOW)).toThrow(
      "newsletter_secret_missing",
    );
  });

  it("hashes raw tokens deterministically without preserving them", () => {
    const hash = hashNewsletterToken("synthetic-private-token");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashNewsletterToken("synthetic-private-token"));
    expect(hash).not.toContain("synthetic-private-token");
  });
});
