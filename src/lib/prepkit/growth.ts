import { z } from "zod";

import { type Locale, locales } from "@/lib/i18n/config";

/**
 * Browser-safe newsletter, badge, and sponsor contracts (prompt 41). Server
 * services in `src/server/prepkit/newsletter.ts` own every state change.
 */

export const NEWSLETTER_STATUSES = [
  "pending",
  "confirmed",
  "unsubscribed",
] as const;
export type NewsletterStatus = (typeof NEWSLETTER_STATUSES)[number];

/** Capture surfaces with a public form. */
export const NEWSLETTER_SURFACES = [
  "home",
  "detail",
  "interview_report",
  "newsletter_page",
] as const;
export type NewsletterSurface = (typeof NEWSLETTER_SURFACES)[number];

export const NEWSLETTER_SOURCES = [
  ...NEWSLETTER_SURFACES,
  "member_settings",
] as const;
export type NewsletterSource = (typeof NEWSLETTER_SOURCES)[number];

export const NEWSLETTER_FREQUENCIES = ["weekly", "monthly"] as const;
export type NewsletterFrequency = (typeof NEWSLETTER_FREQUENCIES)[number];

/**
 * Version of the consent sentence shown beside every form. Change it with
 * the `prepkit.growth.newsletter.consent` copy so stored proof names the
 * exact text a subscriber agreed to.
 */
export const NEWSLETTER_CONSENT_VERSION = "2026-09-29";

/** Confirmation links expire; unsubscribe and preference links do not. */
export const NEWSLETTER_CONFIRM_TTL_MS = 48 * 60 * 60 * 1000;
/** Unconfirmed sign-ups are deleted after this window. */
export const NEWSLETTER_PENDING_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const localeSchema = z.enum(locales as [Locale, ...Locale[]]);

export const newsletterSubscribeInput = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    locale: localeSchema,
    surface: z.enum(NEWSLETTER_SURFACES),
    consent: z.literal(true),
    botToken: z.string().max(4096).optional(),
  })
  .strict();
export type NewsletterSubscribeInput = z.infer<typeof newsletterSubscribeInput>;

export const newsletterTokenInput = z
  .object({ token: z.string().min(20).max(512) })
  .strict();

export const newsletterPreferencesInput = z
  .object({
    token: z.string().min(20).max(512),
    frequency: z.enum(NEWSLETTER_FREQUENCIES),
  })
  .strict();

// ── Badge ───────────────────────────────────────────────────────────────────

export const BADGE_THEMES = ["light", "dark"] as const;
export type BadgeTheme = (typeof BADGE_THEMES)[number];
export const BADGE_WIDTH = 188;
export const BADGE_HEIGHT = 40;

function attr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * The embeddable HTML for an approved listing. The anchor carries the
 * `data-prepkit-badge` marker the verifier looks for, points at the
 * listing's public PrepKit page, and has no `nofollow`. The image is served
 * by `/api/prepkit/badge` with long cache headers.
 */
export function badgeSnippet(input: {
  appUrl: string;
  locale: Locale;
  slug: string;
  theme: BadgeTheme;
  alt: string;
}): string {
  const origin = input.appUrl.replace(/\/+$/, "");
  const href = `${origin}/${input.locale}/listings/${encodeURIComponent(input.slug)}`;
  const src = `${origin}/api/prepkit/badge?theme=${input.theme}&locale=${input.locale}`;
  return `<a href="${attr(href)}" data-prepkit-badge><img src="${attr(src)}" alt="${attr(input.alt)}" width="${BADGE_WIDTH}" height="${BADGE_HEIGHT}" loading="lazy" decoding="async"></a>`;
}
