import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import {
  UNSUBSCRIBE_SCOPES,
  type UnsubscribeScope,
} from "@/lib/prepkit/notifications";

/**
 * Signed one-click unsubscribe links for notification email (prompt 67).
 * The token names a member id and one scope, nothing else. It can only turn
 * that scope off, so it does not expire: the link in an old email must keep
 * working. It is used for unsubscribing only, never to record an open or a
 * click. The key is separate from the newsletter's, derived from the same
 * configured secret; with no secret, signing and verification fail closed.
 */
export type NotificationTokenPayload = { s: string; c: UnsubscribeScope };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function signingKey(): Buffer {
  // Each secret must meet the minimum `src/lib/env.ts` enforces for it.
  const newsletter = process.env.PREPKIT_NEWSLETTER_SECRET;
  const auth = process.env.BETTER_AUTH_SECRET;
  const secret =
    newsletter && newsletter.length >= 32
      ? newsletter
      : !newsletter && auth && auth.length >= 16
        ? auth
        : null;
  if (!secret) throw new Error("notification_secret_missing");
  return createHmac("sha256", secret)
    .update("prepkit-notifications-v1")
    .digest();
}
function mac(body: string): Buffer {
  return createHmac("sha256", signingKey()).update(body).digest();
}

export function signNotificationToken(
  payload: NotificationTokenPayload,
): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${mac(body).toString("base64url")}`;
}

export function verifyNotificationToken(
  token: string,
): NotificationTokenPayload | null {
  if (token.length < 20 || token.length > 512) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  try {
    const expected = mac(body);
    const given = Buffer.from(signature, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    const value = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as Partial<NotificationTokenPayload> | null;
    const scope = UNSUBSCRIBE_SCOPES.find((item) => item === value?.c);
    if (!scope || typeof value?.s !== "string" || !UUID.test(value.s))
      return null;
    return { s: value.s, c: scope };
  } catch {
    return null;
  }
}
