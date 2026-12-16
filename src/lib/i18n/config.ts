import type { Locale, LocaleConfig } from "@/lib/seo/site";
import { localeConfigs, locales } from "@/lib/seo/site";

export type { Locale, LocaleConfig };
export { localeConfigs, locales };

export const defaultLocale: Locale = "en";

export const isLocale = (value: string): value is Locale =>
  (locales as string[]).includes(value);

export function parseLocale(value: string | null | undefined): Locale {
  if (value && isLocale(value)) return value;
  return defaultLocale;
}

/**
 * Resolve the locale from a URL pathname, e.g. "/es/features" -> "es".
 * Every locale (including the default) is prefixed (localePrefix: "always").
 */
export function localeFromPath(pathname: string): Locale {
  const match = pathname.match(/^\/(en|es|fr|de|ar|ru|zh|ja)(?:\/|$)/);
  return match ? (match[1] as Locale) : defaultLocale;
}

/** Strip the locale prefix from a pathname. "/es/features" -> "/features". */
export function stripLocale(pathname: string): string {
  return pathname.replace(/^\/(en|es|fr|de|ar|ru|zh|ja)(?=\/|$)/, "");
}

/** Build a locale-prefixed path. prefixLocale("/features","es") -> "/es/features". */
export function prefixLocale(path: string, locale: Locale): string {
  return `/${locale}${path === "/" ? "" : path}`;
}

/**
 * Canonical + hreflang alternates for a bare, locale-less path ("/features").
 *
 * Next.js REPLACES a parent's `alternates` when a child sets one — it does not
 * deep-merge. So any page declaring a canonical must declare `languages` in the
 * same object or it ships no hreflang at all. Always build both from here.
 *
 * Keys are BCP 47 tags from `localeConfigs` (zh -> "zh-Hans"), matching what
 * `<html lang>` emits.
 */
export function alternatesFor(path: string, locale: Locale) {
  const languages: Record<string, string> = {};
  for (const cfg of Object.values(localeConfigs)) {
    languages[cfg.tag] = prefixLocale(path, cfg.code);
  }
  languages["x-default"] = prefixLocale(path, defaultLocale);
  return { canonical: prefixLocale(path, locale), languages };
}
