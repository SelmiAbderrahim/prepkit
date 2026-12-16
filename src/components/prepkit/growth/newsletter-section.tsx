import { getTranslations } from "next-intl/server";
import type { ComponentProps } from "react";
import { LegalLinks } from "../legal/links";

import type { Locale } from "@/lib/i18n/config";
import type { NewsletterSurface } from "@/lib/prepkit/growth";

import { FOOTER_LEGAL_PATHS } from "../shell/public-footer";
import type {
  NewsletterSignup,
  NewsletterSignupLabels,
} from "./newsletter-signup";

const LABEL_KEYS = [
  "title",
  "intro",
  "optional",
  "emailRequired",
  "emailLabel",
  "consent",
  "privacyLink",
  "submit",
  "submitting",
  "retry",
  "successTitle",
  "successBody",
  "invalidEmail",
  "consentRequired",
  "rateLimited",
  "offline",
  "failed",
] as const satisfies readonly (keyof NewsletterSignupLabels)[];

/**
 * Server-side props for the newsletter form (prompt 41). The copy is
 * resolved on the server and the client leaf receives plain strings, so
 * embedding the form on home, detail, and report surfaces adds no client
 * catalog and keeps the parent tree synchronous.
 */
export async function newsletterSignupProps({
  locale,
  surface,
  compact = false,
}: {
  locale: Locale;
  surface: NewsletterSurface;
  compact?: boolean;
}): Promise<ComponentProps<typeof NewsletterSignup>> {
  const t = await getTranslations({
    locale,
    namespace: "prepkit.growth.newsletter",
  });
  const labels = Object.fromEntries(
    LABEL_KEYS.map((key) => [key, t(key)]),
  ) as NewsletterSignupLabels;
  return {
    locale,
    surface,
    privacyHref: `/${locale}${FOOTER_LEGAL_PATHS.privacy}`,
    labels,
    compact,
    legalLinks: await LegalLinks({ locale, slugs: ["newsletter", "privacy"] }),
  };
}
