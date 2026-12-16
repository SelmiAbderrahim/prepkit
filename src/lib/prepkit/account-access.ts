import { type Locale, isLocale, prefixLocale } from "@/lib/i18n/config";

import { PREPKIT_PATHS, safeReturnPath } from "./shell";

/**
 * Email magic-link account access (prompt 29).
 *
 * better-auth mints a 32-letter token and emails a link to its own
 * `/api/auth/magic-link/verify` endpoint, which consumes the token on the
 * first GET. Mail scanners that prefetch links would burn it before the
 * member clicks. For PrepKit sign-ins the emailed link therefore points at a
 * localized page (`/sign-in/verify`), which navigates to the consuming
 * endpoint from the browser: on its own when signed out, or through
 * "Continue" when scripts are off or a session already exists. Any
 * other link is left untouched.
 */

/** better-auth's default generator: 32 ASCII letters. */
export const MAGIC_LINK_TOKEN_PATTERN = /^[A-Za-z]{32}$/;

export function isMagicLinkTokenShape(value: unknown): value is string {
  return typeof value === "string" && MAGIC_LINK_TOKEN_PATTERN.test(value);
}

/** Resend waits this long; the server limiter remains authoritative. */
export const RESEND_COOLDOWN_SECONDS = 30;

/** Default wait shown when a 429 carries no usable `Retry-After`. */
export const DEFAULT_RETRY_AFTER_SECONDS = 60;

/** Parse a `Retry-After` header (seconds form) into a bounded wait. */
/**
 * The wait a 429 asks for. PrepKit's own limiter sends `Retry-After`;
 * better-auth's built-in limiter sends `X-Retry-After` instead, and without
 * it the notice would show the fallback rather than the real wait.
 */
export function retryAfterHeader(headers: Headers): string | null {
  return headers.get("Retry-After") ?? headers.get("X-Retry-After");
}

export function retryAfterSeconds(
  header: string | null | undefined,
  fallback = DEFAULT_RETRY_AFTER_SECONDS,
): number {
  if (!header || !/^\d{1,6}$/.test(header.trim())) return fallback;
  const seconds = Number(header.trim());
  return Math.min(Math.max(seconds, 1), 24 * 60 * 60);
}

/**
 * The return path travels inside better-auth's callback URLs as a base64url
 * token (`r`). better-auth decodes `callbackURL` an extra time on verify and
 * only trusts relative callbacks with a single `?`, so a nested, percent-
 * encoded path would be rejected. Base64url survives any number of decodes.
 */
export function encodeReturnToken(path: string): string {
  const bytes = new TextEncoder().encode(path);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function decodeReturnToken(token: unknown): string | null {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{1,1024}$/.test(token)) {
    return null;
  }
  try {
    const binary = atob(token.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Validated return path from `next` (our own links) or `r` (auth callbacks). */
export function returnPathFromQuery(
  query: Record<string, string | string[] | undefined>,
  locale: Locale,
): string | null {
  return (
    safeReturnPath(query.next, locale) ??
    safeReturnPath(decodeReturnToken(query.r), locale)
  );
}

/** Relative callback URLs sent with the magic-link request. */
export function signInCallbacks(
  locale: Locale,
  next: string | null,
): { callbackURL: string; errorCallbackURL: string } {
  const token = next ? encodeReturnToken(next) : null;
  return {
    callbackURL: `${prefixLocale(PREPKIT_PATHS.signInComplete, locale)}${
      token ? `?r=${token}` : ""
    }`,
    errorCallbackURL: `${prefixLocale(PREPKIT_PATHS.signInVerify, locale)}?state=failed${
      token ? `&r=${token}` : ""
    }`,
  };
}

const COMPLETE_PATH = new RegExp(
  `^/([a-z]{2})${PREPKIT_PATHS.signInComplete.replace(/\//g, "\\/")}$`,
);

/**
 * Rewrite a better-auth verify URL into the PrepKit interstitial. Only a
 * link whose callback is the PrepKit completion route is rewritten; any
 * other URL, or anything unparseable, is returned unchanged. The origin
 * stays the configured auth origin, so no host is hard-coded.
 */
export function prepkitMagicLinkEmailUrl(betterAuthUrl: string): string {
  let url: URL;
  try {
    url = new URL(betterAuthUrl);
  } catch {
    return betterAuthUrl;
  }
  const token = url.searchParams.get("token");
  const callback = url.searchParams.get("callbackURL");
  if (!callback || !isMagicLinkTokenShape(token)) return betterAuthUrl;

  let callbackUrl: URL;
  try {
    callbackUrl = new URL(callback, url.origin);
  } catch {
    return betterAuthUrl;
  }
  if (callbackUrl.origin !== url.origin) return betterAuthUrl;
  const match = COMPLETE_PATH.exec(callbackUrl.pathname);
  const locale = match?.[1];
  if (!locale || !isLocale(locale)) return betterAuthUrl;

  const verify = new URL(
    prefixLocale(PREPKIT_PATHS.signInVerify, locale),
    url.origin,
  );
  verify.searchParams.set("token", token);
  const next = safeReturnPath(
    decodeReturnToken(callbackUrl.searchParams.get("r")),
    locale,
  );
  if (next) verify.searchParams.set("next", next);
  return verify.toString();
}

/** The consuming better-auth endpoint behind the "Continue" action. */
export function magicLinkConsumeHref(
  locale: Locale,
  token: string,
  next: string | null,
): string {
  const { callbackURL, errorCallbackURL } = signInCallbacks(locale, next);
  const params = new URLSearchParams({ token, callbackURL, errorCallbackURL });
  return `/api/auth/magic-link/verify?${params}`;
}

export type MagicLinkTokenState = "valid" | "expired" | "missing";

export function magicLinkStateFor(
  row: { expiresAt: Date } | undefined,
  now: Date,
): MagicLinkTokenState {
  if (!row) return "missing";
  return row.expiresAt.getTime() > now.getTime() ? "valid" : "expired";
}

export type VerifyScreen =
  | "consume"
  | "expired"
  | "invalid"
  | "alreadyUsed"
  | "unavailable";

/**
 * Pick the verify screen. A missing token row cannot tell "already used"
 * from "never existed"; when the browser already holds a session the link
 * was almost certainly used here, so that member sees "already used". The
 * signed-out case shows the combined invalid copy and a client leaf may
 * refine it from this browser's own consumption marker.
 */
export function verifyScreenFor(input: {
  state: MagicLinkTokenState | "unavailable" | null;
  failed: boolean;
  signedIn: boolean;
}): VerifyScreen {
  if (input.state === "unavailable") return "unavailable";
  if (input.state === "valid" && !input.failed) return "consume";
  if (input.state === "expired") return "expired";
  return input.signedIn ? "alreadyUsed" : "invalid";
}

/**
 * A short, non-reversible marker so this browser can recognise a link it
 * already opened (FNV-1a 32-bit). It is never sent anywhere.
 */
export function tokenFingerprint(token: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/** Minimal client-side email check; the server stays authoritative. */
export function looksLikeEmail(value: string): boolean {
  const email = value.trim();
  return (
    email.length >= 3 &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}
