export type Locale = "en" | "es" | "fr" | "de" | "ar" | "ru" | "zh" | "ja";

export type LocaleConfig = {
  code: Locale;
  /** Native endonym, e.g. "Français", "日本語". */
  name: string;
  /** English name for the language, e.g. "French", "Japanese". */
  englishName: string;
  /** BCP 47 tag used in <html lang> and hreflang. */
  tag: string;
  /** Text direction. */
  dir: "ltr" | "rtl";
};

export const locales: Locale[] = [
  "en",
  "es",
  "fr",
  "de",
  "ar",
  "ru",
  "zh",
  "ja",
];

export const localeConfigs: Record<Locale, LocaleConfig> = {
  en: {
    code: "en",
    name: "English",
    englishName: "English",
    tag: "en",
    dir: "ltr",
  },
  es: {
    code: "es",
    name: "Español",
    englishName: "Spanish",
    tag: "es",
    dir: "ltr",
  },
  fr: {
    code: "fr",
    name: "Français",
    englishName: "French",
    tag: "fr",
    dir: "ltr",
  },
  de: {
    code: "de",
    name: "Deutsch",
    englishName: "German",
    tag: "de",
    dir: "ltr",
  },
  ar: {
    code: "ar",
    name: "العربية",
    englishName: "Arabic",
    tag: "ar",
    dir: "rtl",
  },
  ru: {
    code: "ru",
    name: "Русский",
    englishName: "Russian",
    tag: "ru",
    dir: "ltr",
  },
  zh: {
    code: "zh",
    name: "中文",
    englishName: "Chinese",
    tag: "zh-Hans",
    dir: "ltr",
  },
  ja: {
    code: "ja",
    name: "日本語",
    englishName: "Japanese",
    tag: "ja",
    dir: "ltr",
  },
};

export const isRTL = (locale: Locale): boolean =>
  localeConfigs[locale].dir === "rtl";

/**
 * Runtime product identity.
 *
 * `url` is the canonical origin and always comes from the validated
 * `NEXT_PUBLIC_APP_URL`; the production domain is never hard-coded here.
 * The icon set is prompt 45's vector identity in `public/brand/prepkit/`
 * (see `public/brand/manifest.json`). Localized titles and descriptions
 * come from the `prepkit.*` catalogs; `description` below is only the
 * English fallback for surfaces without a locale.
 */
export const siteConfig = {
  name: "PrepKit",
  description:
    "A curated, sourced directory of software engineering interview prep: resources, role roadmaps, topic and company questions, and a practice interviewer that uses your own AI provider key.",
  url: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  assets: {
    logo: "/brand/prepkit/wordmark-light.svg",
    logoInverse: "/brand/prepkit/wordmark-dark.svg",
    mark: "/brand/prepkit/mark-light.svg",
    favicon: "/brand/prepkit/icon-source.svg",
    faviconIco: "/favicon.ico",
    icon16: "/brand/prepkit/favicon-16.png",
    icon32: "/brand/prepkit/favicon-32.png",
    icon192: "/brand/prepkit/app-192.png",
    icon512: "/brand/prepkit/app-512.png",
    maskableIcon512: "/brand/prepkit/maskable-512.png",
    appleTouchIcon: "/brand/prepkit/apple-touch-icon.png",
    manifest: "/site.webmanifest",
    organizationLogo: "/brand/prepkit/app-512.png",
  } as const,
  defaultLocale: "en" as Locale,
  locales,
  localeConfigs,
  keywords: [
    "software engineering interview prep",
    "coding interview resources",
    "system design interview",
    "company interview process",
    "interview roadmap",
    "mock interview practice",
  ],
};

export function absoluteSiteUrl(path: `/${string}`): string {
  return `${siteConfig.url.replace(/\/$/, "")}${path}`;
}
