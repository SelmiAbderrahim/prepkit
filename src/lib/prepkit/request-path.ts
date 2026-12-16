/**
 * Request header that carries the current locale-prefixed path and query
 * from the middleware to server layouts. Layouts cannot read the URL on
 * their own, and the shells need it to build a return path when a session is
 * missing or expired. The middleware always overwrites the header, so a
 * client cannot inject its own value.
 *
 * Kept in its own module so the edge middleware bundle stays tiny.
 */
export const PREPKIT_PATH_HEADER = "x-prepkit-path";
/** Internal rewrite hint; middleware overwrites caller-supplied values. */
export const PREPKIT_HTTP_STATUS_HEADER = "x-prepkit-error-status";

/** Bound the forwarded value; longer paths are dropped, never truncated. */
export const PREPKIT_PATH_HEADER_MAX_LENGTH = 1024;

export function requestPathHeaderValue(
  pathname: string,
  search: string,
): string | null {
  const value = `${pathname}${search}`;
  return value.length <= PREPKIT_PATH_HEADER_MAX_LENGTH ? value : null;
}

const PRIVATE_PATH = /^\/(en|es|fr|de|ar|ru|zh|ja)\/member(?:\/|$)/;
const SESSION_COOKIE = /^(?:__Secure-)?better-auth\.session_token$/;

/**
 * Edge pre-check for the private shells. A request with no session cookie
 * at all can be redirected to sign-in with a real 307 before rendering
 * starts (the locale layout streams, so a layout redirect would otherwise
 * arrive as a client-side refresh). Anything with a cookie still goes to the
 * layout, which validates the session and role on the server.
 */
export function anonymousPrivateRedirect(
  pathname: string,
  search: string,
  cookieNames: readonly string[],
): string | null {
  const match = PRIVATE_PATH.exec(pathname);
  if (!match) return null;
  if (cookieNames.some((name) => SESSION_COOKIE.test(name))) return null;
  const next = requestPathHeaderValue(pathname, search);
  const query = next ? `?${new URLSearchParams({ next })}` : "";
  return `/${match[1]}/sign-in${query}`;
}

/**
 * Prompt 70 P1-2: public page families whose HTML is the same for every
 * visitor (no per-viewer bytes; islands load after hydration). Anything not
 * listed keeps the framework's `private, no-store`.
 */
const PUBLIC_CACHE_PATH =
  /^\/(en|es|fr|de|ar|ru|zh|ja)(?:\/(?:search|browse|faq|sitemap|ai-rounds|roadmaps|questions|companies|companies\/ai-policies|legal|(?:listings|roadmaps|questions|companies|categories|types|best|topics|languages|legal)\/[a-z0-9-]+))?\/?$/;

/** Shared caches may keep a public page for a minute, then revalidate. */
export const PUBLIC_HTML_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

/**
 * The `Cache-Control` for an anonymous GET of an allowlisted public page,
 * or null (session cookie present, another method, or a private path).
 */
export function publicCacheControl(
  method: string,
  pathname: string,
  cookieNames: readonly string[],
  request: {
    /** An RSC, prefetch or router-state request (flight data, not HTML). */
    flight?: boolean;
    /** Free-text search: kept out of shared cache files and keys. */
    query?: boolean;
  } = {},
): string | null {
  if (method !== "GET" && method !== "HEAD") return null;
  if (cookieNames.some((name) => SESSION_COOKIE.test(name))) return null;
  // Prompt 70 security review: a CDN that ignores `Vary` must never serve
  // flight data as HTML, and a visitor's search text stays out of shared
  // caches.
  if (request.flight || request.query) return null;
  return PUBLIC_CACHE_PATH.test(pathname) ? PUBLIC_HTML_CACHE_CONTROL : null;
}
