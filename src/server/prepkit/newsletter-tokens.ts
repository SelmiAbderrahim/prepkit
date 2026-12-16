import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed newsletter links (prompt 41). A token is
 * `base64url(payload).base64url(HMAC-SHA256)`; the payload names its
 * purpose, the subscriber id, and for confirmation links the token version
 * and expiry. No email address or other personal data is inside.
 *
 * - `confirm` links expire after 48 hours and die when a newer confirmation
 *   is requested (the version is bumped).
 * - `manage` links (preferences and unsubscribe) do not expire, so the
 *   unsubscribe link in an old email always works.
 *
 * The key is `PREPKIT_NEWSLETTER_SECRET`, or an HMAC-derived key from
 * `BETTER_AUTH_SECRET` when the dedicated secret is not configured. With
 * neither, signing and verification fail closed.
 */

export type NewsletterTokenPurpose = "confirm" | "manage";

export type NewsletterTokenPayload = {
  p: NewsletterTokenPurpose;
  s: string;
  v?: number;
  e?: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function signingKey(): Buffer {
  const dedicated = process.env.PREPKIT_NEWSLETTER_SECRET;
  if (dedicated && dedicated.length >= 32) return Buffer.from(dedicated);
  const auth = process.env.BETTER_AUTH_SECRET;
  if (auth && auth.length >= 16) {
    return createHmac("sha256", auth).update("prepkit-newsletter-v1").digest();
  }
  throw new Error("newsletter_secret_missing");
}

function mac(body: string): Buffer {
  return createHmac("sha256", signingKey()).update(body).digest();
}

export function signNewsletterToken(payload: NewsletterTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${mac(body).toString("base64url")}`;
}

/** The payload for a valid, unexpired token of `purpose`, or null. */
export function verifyNewsletterToken(
  token: string,
  purpose: NewsletterTokenPurpose,
  now: Date = new Date(),
): NewsletterTokenPayload | null {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = mac(body);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  let payload: NewsletterTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (payload?.p !== purpose || typeof payload.s !== "string") return null;
  if (!UUID.test(payload.s)) return null;
  if (purpose === "confirm") {
    if (
      typeof payload.v !== "number" ||
      typeof payload.e !== "number" ||
      payload.e * 1000 <= now.getTime()
    ) {
      return null;
    }
  }
  return payload;
}

/** Rate-limit subject for a token; the raw token never enters Redis. */
export function hashNewsletterToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
