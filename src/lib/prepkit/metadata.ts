import { siteConfig } from "@/lib/seo/site";
import type { Metadata } from "next";

import { type Locale, alternatesFor } from "@/lib/i18n/config";

import { PREPKIT_BRAND_NAME } from "./shell";

/**
 * Route metadata policy for PrepKit shells (prompt 29).
 *
 * - `public`: indexable, self-canonical, hreflang for all eight locales.
 * - `utility`: public but not an index target (search results, account
 *   access); `noindex, follow` so crawlers can still reach linked pages.
 * - `private`: member pages; `noindex, nofollow`.
 *
 * Canonicals are relative and resolve against `metadataBase`, which the root
 * layout sets from `siteConfig.url` (`NEXT_PUBLIC_APP_URL`). No host is
 * hard-coded here.
 */
export type RouteVisibility = "public" | "utility" | "private";

export function prepkitMetadata(input: {
  locale: Locale;
  path: string;
  title: string;
  description: string;
  visibility: RouteVisibility;
  /** Set for pages whose URL carries a secret (magic-link token). */
  noReferrer?: boolean;
  /** Locale-relative card route; defaults to the shared directory card. */
  ogPath?: string;
  /** Localized `og:image:alt` for pages that own a card. */
  ogAlt?: string;
}): Metadata {
  const canonicalPath =
    input.visibility === "utility" &&
    /^\/(search|categories|types)(\/|$)/.test(input.path)
      ? "/browse"
      : input.path;
  const alternates = alternatesFor(canonicalPath, input.locale);
  const metadata: Metadata = {
    title: { absolute: `${input.title} · ${PREPKIT_BRAND_NAME}` },
    description: input.description,
    alternates:
      input.visibility === "private"
        ? { canonical: alternates.canonical }
        : alternates,
    robots:
      input.visibility === "public"
        ? { index: true, follow: true }
        : {
            index: false,
            follow: input.visibility === "utility",
            googleBot: {
              index: false,
              follow: input.visibility === "utility",
            },
          },
  };
  if (input.visibility !== "private") {
    const image = `${siteConfig.url}/${input.locale}${input.ogPath ?? "/browse/og"}`;
    metadata.openGraph = {
      title: input.title,
      description: input.description,
      url: `${siteConfig.url}${alternates.canonical}`,
      siteName: PREPKIT_BRAND_NAME,
      locale: input.locale,
      alternateLocale: siteConfig.locales.filter(
        (locale) => locale !== input.locale,
      ),
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          ...(input.ogAlt ? { alt: input.ogAlt } : {}),
        },
      ],
    };
    metadata.twitter = {
      card: "summary_large_image",
      title: input.title,
      description: input.description,
      images: [image],
    };
  }
  if (input.noReferrer) metadata.referrer = "no-referrer";
  return metadata;
}

/**
 * Metadata for a route the viewer may not open. It names nothing about the
 * hidden page, so a denied request cannot learn a workspace title.
 */
/**
 * Prompt 70 P3-7: the one title every not-found page carries, localized
 * with the brand suffix (`We couldn't find that page · PrepKit`).
 */
export function notFoundTitle(localizedTitle: string): string {
  return `${localizedTitle} · ${PREPKIT_BRAND_NAME}`;
}

export function concealedMetadata(title: string): Metadata {
  return {
    title: { absolute: `${title} · ${PREPKIT_BRAND_NAME}` },
    robots: {
      index: false,
      follow: false,
      googleBot: { index: false, follow: false },
    },
  };
}
