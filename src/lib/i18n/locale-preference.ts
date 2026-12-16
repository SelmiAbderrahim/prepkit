import { type Locale, isLocale, stripLocale } from "./config";

/**
 * Prompt 62 P1-1: one locale source of truth.
 *
 * 1. The member's profile locale (`account.preferences.locale`), when set.
 * 2. The `NEXT_LOCALE` cookie: an explicit choice made on this device. The
 *    profile copies itself into it, the header menu and Settings write it,
 *    and "Use browser language" deletes it.
 * 3. The URL. A locale-prefixed URL always renders in that locale; a bare
 *    URL goes to the cookie's locale, else to the browser's language.
 *
 * next-intl's own cookie sync is off (`localeCookie: false` in
 * `src/i18n/routing.ts`), because it rewrote the cookie on every page view
 * and so could never hold a choice, or the absence of one.
 */
export const LOCALE_COOKIE = "NEXT_LOCALE";
/** One year, like next-intl's default. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** A `document.cookie` assignment that stores `locale`, or deletes the choice. */
export function localeCookieString(
  locale: Locale | null,
  secure: boolean,
): string {
  const value = locale ?? "";
  const maxAge = locale ? LOCALE_COOKIE_MAX_AGE : 0;
  return `${LOCALE_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax${
    secure ? "; Secure" : ""
  }`;
}

/** Store (or, with `null`, clear) this device's language choice. */
export function writeLocaleCookie(locale: Locale | null): void {
  if (typeof document === "undefined") return;
  document.cookie = localeCookieString(
    locale,
    window.location.protocol === "https:",
  );
}

/** The stored choice, read from a cookie header or `document.cookie`. */
export function readLocaleCookie(cookieHeader: string): Locale | null {
  const match = new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]*)`).exec(
    cookieHeader,
  );
  const value = match?.[1] ?? "";
  return isLocale(value) ? value : null;
}

/**
 * Where a bare (unprefixed) path goes when this device has a stored choice;
 * `null` for a prefixed path or no valid choice, so next-intl falls back to
 * the browser's Accept-Language.
 */
export function preferredLocaleRedirect(
  pathname: string,
  search: string,
  stored: string | null | undefined,
): string | null {
  if (!stored || !isLocale(stored)) return null;
  if (stripLocale(pathname) !== pathname) return null;
  const rest = pathname === "/" ? "" : pathname;
  return `/${stored}${rest}${search}`;
}
