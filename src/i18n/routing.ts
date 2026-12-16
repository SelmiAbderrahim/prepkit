import { defaultLocale, locales } from "@/lib/i18n/config";
import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: "always",
  // Each page's metadata is the single hreflang source: it lists only the
  // qualifying indexable equivalents, tags Chinese as `zh-Hans`, and points
  // `x-default` at the default locale. The middleware `Link` header would
  // add a second, conflicting set (`zh`, and `x-default` on the redirecting
  // root), so it stays off (prompt 58, SEO completeness standard).
  alternateLinks: false,
  // P1-1: `NEXT_LOCALE` holds an explicit choice (header menu, Settings,
  // profile) and is managed in `src/lib/i18n/locale-preference.ts`. The
  // default sync rewrote it on every page view, so "use the browser
  // language" could never stick.
  localeCookie: false,
});
